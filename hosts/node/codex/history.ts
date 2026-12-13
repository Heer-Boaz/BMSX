import { codexPrompt, replaceCodexPrompt } from './input';
import type { AssistantSourceReference, AssistantConfiguration, AssistantHistoryEntry, AssistantHistoryPage, AssistantModelSelection, AssistantQueuedMessage, AssistantThread, AssistantTranscriptPage } from '../../common/assistant_protocol';
import type { CodexUserInput } from './input';
import type { AssistantTool } from '../assistant/provider';
import { CodexAdmissionError, type CodexTurn } from './protocol';
import type { CodexStdio } from './stdio';
import type { CodexModels } from './models';

type StoredThread = { id: string; name: string | null; preview: string; updatedAt: number; model: string | null; modelProvider: string; reasoningEffort: string | null };
type StoredItem =
	| { type: 'userMessage'; content: CodexUserInput[] }
	| { type: 'agentMessage'; text: string }
	| { type: 'dynamicToolCall'; tool: string; status: string }
	| { type: 'reasoning' | 'contextCompaction' };
type ThreadAdmission = { thread: StoredThread; cwd: string; approvalPolicy: string; sandbox: { type: string; networkAccess: boolean };
	model: string; modelProvider: string; reasoningEffort: string | null; serviceTier: string | null };
type QueuedSubmission = { id: string; input: CodexUserInput[] };

/** Codex owns durable transcripts and queues. Browsing is metadata IO, never thread resumption or inference. */
export class CodexHistory {
	public selected: AssistantThread | undefined;
	public loaded = false;
	public configuration: AssistantConfiguration | undefined;
	public constructor(private readonly rpc: CodexStdio, private readonly cwd: string, private readonly tools: readonly AssistantTool[], private readonly models: CodexModels) {}

	public async list(cursor?: string, search?: string): Promise<AssistantHistoryPage> {
		const page = await this.rpc.request<{ data: StoredThread[]; nextCursor: string | null }>('thread/list', {
			cursor, searchTerm: search, limit: 40, sortKey: 'updated_at', modelProviders: [],
		});
		return { threads: page.data.map(threadSummary), nextCursor: page.nextCursor };
	}

	public async read(id: string, cursor?: string): Promise<AssistantTranscriptPage> {
		const { thread } = await this.rpc.request<{ thread: StoredThread }>('thread/read', { threadId: id, includeTurns: false });
		const page = await this.rpc.request<{ data: (CodexTurn & { items: StoredItem[] })[]; nextCursor: string | null }>('thread/turns/list', {
			threadId: id, cursor, limit: 20, sortDirection: 'desc', itemsView: 'full',
		});
		const entries: AssistantHistoryEntry[] = [];
		for (const turn of page.data.reverse()) {
			for (const item of turn.items) {
				switch (item.type) {
					// Native image parts and reference metadata stay separate from prompt text.
					case 'userMessage': entries.push({ kind: 'user', ...codexPrompt(item.content) }); break;
					case 'agentMessage': entries.push({ kind: 'assistant', text: item.text }); break;
					case 'dynamicToolCall': entries.push({ kind: 'status', text: `Historical tool: ${item.tool} (${item.status}). No active source/edit rights.` }); break;
					case 'contextCompaction': entries.push({ kind: 'status', text: 'Conversation context compacted by Codex.' }); break;
				}
			}
			// Match live presentation: a reply already shows ordinary completion.
			if (turn.status !== 'completed') entries.push({ kind: 'status', text: turn.status === 'failed' ? `Turn failed: ${turn.error!.message}` : `Turn ${turn.status}.` });
		}
		return { thread: threadSummary(thread), configuration: this.models.resolve({ agent: 'Codex', model: thread.model, provider: thread.modelProvider,
			effort: thread.reasoningEffort, serviceTier: null }), entries, nextCursor: page.nextCursor };
	}

	public async select(thread: AssistantThread | undefined): Promise<void> {
		if (this.loaded) await this.rpc.request('thread/unsubscribe', { threadId: this.selected!.id });
		this.loaded = false;
		this.configuration = undefined;
		this.selected = thread;
	}

	public async load(prompt: string, selection?: AssistantModelSelection): Promise<AssistantThread> {
		if (this.loaded) return this.selected!;
		const creating = this.selected === undefined;
		const admission = this.selected
			? await this.rpc.request<ThreadAdmission>('thread/resume', { threadId: this.selected.id,
				cwd: this.cwd, sandbox: 'danger-full-access', approvalPolicy: 'never', excludeTurns: true })
			: await this.rpc.request<ThreadAdmission>('thread/start', { cwd: this.cwd, sandbox: 'danger-full-access', approvalPolicy: 'never',
				model: selection?.model, serviceTier: selection?.serviceTier,
				config: selection?.effort === undefined ? undefined : { model_reasoning_effort: selection.effort },
				ephemeral: false, environments: [], selectedCapabilityRoots: [],
				dynamicTools: this.tools.map(tool => ({ type: 'function', ...tool })) });
		if (admission.cwd !== this.cwd || admission.approvalPolicy !== 'never'
			|| admission.sandbox.type !== 'dangerFullAccess') {
			throw new CodexAdmissionError('Codex thread changed the admitted sandbox');
		}
		this.selected = threadSummary(admission.thread);
		if (creating) {
			// Native preview concatenates all user input blocks, including Studio workspace
			// context. Give new conversations the actual prompt as a durable native name.
			// disable-next-line newline_normalization_pattern -- A conversation name is the first prompt line; no prompt/source text is rewritten.
			const name = Array.from(prompt.trim().split(/\r?\n/, 1)[0]).slice(0, 80).join('') || 'Image conversation';
			await this.rpc.request('thread/name/set', { threadId: this.selected.id, name });
			this.selected.title = name;
		}
		this.configuration = this.models.resolve({ agent: 'Codex', model: admission.model, provider: admission.modelProvider,
			effort: admission.reasoningEffort, serviceTier: admission.serviceTier });
		this.loaded = true;
		return this.selected;
	}

	public async queue(id: string): Promise<AssistantQueuedMessage[]> {
		return (await this.readQueue(id)).map(item => ({ id: item.id, ...codexPrompt(item.input) }));
	}

	public async updateQueued(threadId: string, id: string, prompt: string, references: readonly AssistantSourceReference[] = [], images: readonly string[] = []): Promise<void> {
		const item = (await this.readQueue(threadId)).find(item => item.id === id);
		if (!item) throw new Error('That queued message has already been dispatched or removed');
		// Editing the user prompt must not erase the review observations admitted
		// with it. Native update replaces a full input, not just its final text.
		replaceCodexPrompt(item.input, prompt, references, images);
		await this.rpc.request('thread/queue/update', { threadId, queuedSubmissionId: id, input: item.input });
	}

	private async readQueue(id: string): Promise<QueuedSubmission[]> {
		const messages: QueuedSubmission[] = [];
		let cursor: string | null = null;
		do {
			const page = await this.rpc.request<{ data: QueuedSubmission[]; nextCursor: string | null }>('thread/queue/list', {
				threadId: id, cursor,
			});
			messages.push(...page.data);
			cursor = page.nextCursor;
		} while (cursor !== null);
		return messages;
	}
}

function threadSummary(thread: StoredThread): AssistantThread {
	return { id: thread.id, title: thread.name === null ? thread.preview : thread.name, updatedAt: thread.updatedAt };
}
