import { setImmediate } from 'node:timers/promises';
import type { AssistantAccount, AssistantCommand, AssistantConnection, AssistantConnectionFactory, AssistantEvent, AssistantReply,
	AssistantSourceReference, AssistantToolResult } from '../../../hosts/common/assistant_protocol';

type CommandType = Exclude<AssistantCommand['type'], 'tool-result'>;
type Command<K extends CommandType> = Extract<AssistantCommand, { type: K }>;
export type TurnInput = { prompt: string; references?: readonly AssistantSourceReference[]; images?: readonly string[] };
/** One provider turn. Its tool calls run against the real Studio tools; anything else it emits is written here. */
export type TurnScript = (turn: ScriptedTurn) => Promise<void>;
export type CommandHandler<K extends CommandType> = (command: Command<K>, assistant: ScriptedAssistant) => AssistantReply | undefined | Promise<AssistantReply | undefined>;
export type CommandHandlers = { [K in CommandType]?: CommandHandler<K> };
type TurnStatus = Extract<AssistantEvent, { type: 'turn-completed' }>['status'];
/** A provider error the scenario intends; any other handler error fails the test. */
export class ScriptedRefusal extends Error {}

/**
 * A scripted provider at the Studio connection boundary. Its own behaviour is only what
 * hosts/common/assistant_protocol.ts states; every provider decision (queues, interrupts,
 * threads, models, sign-in) belongs to the scenario's handlers and turn scripts.
 */
export class ScriptedAssistant {
	public readonly commands: AssistantCommand[] = [];
	public readonly opened: string[] = [];
	public readonly turns: ScriptedTurn[] = [];
	public connects = 0;
	public account: AssistantAccount;
	public connection: ScriptedConnection | undefined;
	private readonly failures: unknown[] = [];
	private readonly scripts: TurnScript[];
	private readonly handlers: CommandHandlers;
	private readonly onConnect?: (assistant: ScriptedAssistant) => void;

	public constructor(scripts: readonly TurnScript[], options: { account?: AssistantAccount; handle?: CommandHandlers; onConnect?: (assistant: ScriptedAssistant) => void } = {}) {
		this.scripts = [...scripts];
		this.account = options.account ?? { connected: true, requiresLogin: false };
		this.handlers = options.handle ?? {};
		this.onConnect = options.onConnect;
	}

	public readonly connect: AssistantConnectionFactory = async (signal, onEvent) => {
		const connection = new ScriptedConnection(this, signal, onEvent, `lease-${++this.connects}`);
		this.connection = connection;
		this.onConnect?.(this);
		return connection;
	};

	/** The latest turn the scenario started that has not completed. */
	public get active(): ScriptedTurn | undefined {
		const turn = this.turns.at(-1);
		return turn === undefined || turn.completed ? undefined : turn;
	}

	public emit(event: AssistantEvent): void { this.connection!.deliver(event); }

	/** A turn reported by its user message; its script decides everything after that. */
	public begin(input: TurnInput, script = this.nextScript()): ScriptedTurn {
		const turn = new ScriptedTurn(this, `turn-${this.turns.length + 1}`, input);
		this.turns.push(turn);
		this.emit({ type: 'turn-started', turnId: turn.id });
		this.emit({ type: 'user-message', turnId: turn.id, itemId: `${turn.id}:user`, text: input.prompt, references: input.references, images: input.images });
		void script(turn).then(() => turn.complete('completed'), error => {
			if (turn.signal.aborted && error === turn.signal.reason) return;
			this.fail(error);
			turn.complete('failed', String(error));
		});
		return turn;
	}

	public nextScript(): TurnScript {
		const script = this.scripts.shift();
		if (script === undefined) throw new Error('No scripted turn remains');
		return script;
	}

	/** Frame-driven tests surface a provider-side failure at the next frame. */
	public throwIfFailed(): void { if (this.failures.length !== 0) throw this.failures[0]; }
	public verify(): void {
		this.throwIfFailed();
		if (this.scripts.length !== 0) throw new Error(`${this.scripts.length} scripted turns never ran`);
	}

	public fail(error: unknown): void { this.failures.push(error); }

	public async receive(command: AssistantCommand): Promise<AssistantReply | undefined> {
		this.commands.push(command);
		try {
			if (command.type === 'tool-result') {
				const turn = this.turns.find(turn => turn.pending.has(command.requestId));
				if (turn === undefined) throw new Error(`Tool result for unknown request ${command.requestId}`);
				turn.answer(command.requestId, { success: command.success, text: command.text, images: command.images });
				return undefined;
			}
			const handler = this.handlers[command.type] as CommandHandler<typeof command.type> | undefined;
			if (handler !== undefined) return await handler(command as never, this);
			if (command.type === 'start') return { turnId: this.begin(command).id };
			throw new Error(`No scripted handler for ${command.type}`);
		} catch (error) {
			if (!(error instanceof ScriptedRefusal)) this.fail(error);
			throw error;
		}
	}
}

export class ScriptedConnection implements AssistantConnection {
	private readonly lifetime = new AbortController();
	public readonly signal = this.lifetime.signal;
	public readonly closed: Promise<void>;
	public account: AssistantAccount;
	private readonly events: AssistantEvent[] = [];
	private delivering = false;
	private readonly onAbort = () => this.close(this.parent.reason);

	public constructor(private readonly assistant: ScriptedAssistant, private readonly parent: AbortSignal,
		private readonly onEvent: (event: AssistantEvent) => void, lease: string) {
		parent.throwIfAborted();
		parent.addEventListener('abort', this.onAbort, { once: true });
		this.closed = new Promise(resolve => this.signal.addEventListener('abort', () => resolve(), { once: true }));
		this.account = assistant.account;
		onEvent({ type: 'connected', lease, account: this.account });
	}

	public async send(command: AssistantCommand): Promise<AssistantReply | undefined> {
		this.signal.throwIfAborted();
		return this.assistant.receive(command);
	}

	public openLoginPage(url: string): void { this.assistant.opened.push(url); }

	public close(error?: Error): void {
		this.parent.removeEventListener('abort', this.onAbort);
		this.lifetime.abort(error);
		for (const turn of this.assistant.turns) turn.retire();
	}

	/** Ordered, one task after the command or script step that produced it, like a stream. */
	public deliver(event: AssistantEvent): void {
		if (this.signal.aborted) return;
		this.events.push(event);
		if (!this.delivering) { this.delivering = true; void this.drain(); }
	}

	private async drain(): Promise<void> {
		for (let event = this.events.shift(); event !== undefined; event = this.events.shift()) {
			await setImmediate();
			if (this.signal.aborted) break;
			if (event.type === 'account-changed') this.account = event.account;
			this.onEvent(event);
			if (event.type === 'closed') this.close(event.error === undefined ? undefined : new Error(event.error));
		}
		this.events.length = 0;
		this.delivering = false;
	}
}

export class ScriptedTurn {
	public readonly pending = new Map<string, (result: AssistantToolResult) => void>();
	public completed = false;
	private readonly lifetime = new AbortController();
	public readonly signal = this.lifetime.signal;
	private requests = 0;
	private messages = 0;

	public constructor(private readonly assistant: ScriptedAssistant, public readonly id: string, public readonly input: TurnInput) {}

	/** A Studio tool call, answered by the conversation's real tool service. */
	public call(name: string, args: unknown): Promise<AssistantToolResult> {
		this.signal.throwIfAborted();
		const requestId = `${this.id}:call-${++this.requests}`;
		return new Promise((resolve, reject) => {
			this.pending.set(requestId, resolve);
			this.signal.addEventListener('abort', () => reject(this.signal.reason), { once: true });
			this.assistant.emit({ type: 'tool-request', requestId, name, arguments: args });
		});
	}

	/** A successful call's JSON result. */
	public async value(name: string, args: unknown): Promise<any> {
		const result = await this.call(name, args);
		if (!result.success) throw new Error(`${name} failed: ${result.text}`);
		return JSON.parse(result.text);
	}

	/** A script step that waits for the scenario to end this turn. */
	public hold(): Promise<never> {
		return new Promise((_resolve, reject) => {
			if (this.signal.aborted) reject(this.signal.reason);
			else this.signal.addEventListener('abort', () => reject(this.signal.reason), { once: true });
		});
	}

	public say(text: string): void {
		this.signal.throwIfAborted();
		this.assistant.emit({ type: 'message', turnId: this.id, itemId: `${this.id}:message-${++this.messages}`, text });
	}

	public answer(requestId: string, result: AssistantToolResult): void {
		const resolve = this.pending.get(requestId)!;
		this.pending.delete(requestId);
		resolve(result);
	}

	/** Ends the turn; a script still running stops at its next call. */
	public complete(status: TurnStatus, error?: string): void {
		if (this.completed) return;
		this.completed = true;
		this.assistant.emit({ type: 'turn-completed', turnId: this.id, status, error });
		this.retire();
	}

	public retire(): void {
		this.completed = true;
		this.pending.clear();
		this.lifetime.abort(new Error(`Scripted ${this.id} retired`));
	}
}
