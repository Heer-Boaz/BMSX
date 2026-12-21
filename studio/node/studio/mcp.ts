import { BUILD_TOOLS, callBuildTool } from '../builds/tools';
import type { StudioBuildJobs } from '../builds/jobs';
import { decodeTargetRequest } from '../builds/api';
import type { WorkspaceProjects } from '../workspace/projects';
import { PROJECT_TOOLS, decodeCartridgeTarget } from '../workspace/projects_api';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { imageDataUrlContent } from 'bmsx-hosts/common/image';
import type { StudioToolDefinition, StudioToolResult } from '../../common/studio_tools';
import type { StudioSessions } from './sessions';
import { STUDIO_UI_TOOLS } from '../../workbench/services/assistant/ui_tool_protocol';

const INSTRUCTIONS = 'BMSX Studio tools operate on explicit browser or server-owned headless Studio sessions, independently of this conversation. '
	+ 'Successful results expose the domain value as structuredContent.result and matching JSON text. Images are separate image blocks. '
	+ 'Call studio_list_sessions first. Reuse the intended session with studio_open_context. Only start a new headless Studio if needed; it opens the current dist/ ROM by cartridge shortname, no build job required. '
	+ 'Pass toolContext to live tools. Handles and receipts belong to that context. After source changes or reconnection, open a fresh context on the SAME session, not a new Studio. Close unused contexts. '
	+ 'For edits to existing Lua modules use studio_runtime_status then studio_reboot_runtime in that session. This resets gameplay. Builds write dist/ and do not replace running media. '
	+ 'Headless Studio supports UI input and studio_resolve_review. In a browser the user approves edits in the review pane. '
	+ 'Keep its context open until review settles. Use a fresh context to check source/Save status afterwards. '
	+ 'Neither listing sessions nor opening a context starts Codex, signs in, pauses the game or executes Lua. '
	+ 'Multiple contexts may inspect the same Studio; physical execution admission remains with Studio.';

const MANAGEMENT_TOOLS: Tool[] = [
	{ name: 'studio_list_sessions', description: 'List browser and headless Studios. Reuse an existing session for the intended cart with studio_open_context. Select the actual target explicitly; no first-window or active-chat routing.',
		inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
	{ name: 'studio_open_context', description: 'Open a tool context on a listed Studio session. Returns toolContext for live tools. Open a fresh context on the same session to read changed source. Does not start or reset the game.',
		inputSchema: { type: 'object', properties: { session: { type: 'string' } }, required: ['session'], additionalProperties: false } },
	{ name: 'studio_close_context', description: 'Release a tool context, cancel its unfinished operations and invalidate pending reviews. Does not stop another context, undo completed work or roll back accepted Saves.',
		inputSchema: { type: 'object', properties: { toolContext: { type: 'string' } }, required: ['toolContext'], additionalProperties: false } },
	{ name: 'studio_read_review', description: 'Read the current state of a proposal created in this context. Headless proposals can be resolved with studio_resolve_review; browser proposals appear in the user review pane. Applied means source edits were accepted, not proof of Save or installed code. Do not busy-poll.',
		inputSchema: { type: 'object', properties: { toolContext: { type: 'string' }, review: { type: 'string' } }, required: ['toolContext', 'review'], additionalProperties: false },
		annotations: { readOnlyHint: true, openWorldHint: false } },
	{ name: 'studio_resolve_review', description: 'Explicitly resolve a source proposal from this context. Apply in headless Studio; in the browser the user approves edits in the review pane. Any context can discard its own proposal. Applies through ordinary Studio source/Undo ownership, without Saving or installing code. Read fresh source receipts in a new tool context afterwards.',
		inputSchema: { type: 'object', properties: { toolContext: { type: 'string' }, review: { type: 'string' }, decision: { type: 'string', enum: ['apply', 'discard'] } },
			required: ['toolContext', 'review', 'decision'], additionalProperties: false } },
];

const HEADLESS_TOOLS: Tool[] = [
	{ name: 'studio_start_headless', description: 'Open dist/<target>.rom and its companions in a new headless Studio. No Studio build job required. If missing, run the project build or studio_build_cart and wait for completion. Reuse a listed session for Lua edits with studio_reboot_runtime. Open a tool context with the returned session.id.',
		inputSchema: { type: 'object', properties: {
			requestId: { type: 'string', description: 'New UUID for this start. Reuse only to recover a lost reply on this server.' },
			target: { type: 'string', description: 'Cartridge shortname from studio_build_targets, not a path.' },
		}, required: ['requestId', 'target'], additionalProperties: false } },
	{ name: 'studio_close_headless', description: 'Close an explicitly identified server-owned headless Studio, never a human browser window. Specify discardUnsaved=false to refuse while source documents are dirty and return their identities; true explicitly discards those unsaved drafts. Accepted Saves still drain before shutdown. Closing invalidates its contexts and unfinished operations; it never rolls back completed source writes.',
		inputSchema: { type: 'object', properties: { session: { type: 'string' }, discardUnsaved: { type: 'boolean' } },
			required: ['session', 'discardUnsaved'], additionalProperties: false } },
];

type Context = { session: string; lifetime: AbortController };
type Client = { server: Server; transport: StreamableHTTPServerTransport; contexts: Map<string, Context>; lifetime: AbortController };

/** Official MCP transport/protocol; domain schemas and admission remain owned by Studio. */
export class StudioMcpApi {
	private readonly clients = new Map<string, Client>();
	private readonly tools: Tool[];
	private readonly names: Set<string>;
	private closing = false;
	public constructor(private readonly sessions: StudioSessions, definitions: readonly StudioToolDefinition[],
		private readonly builds: StudioBuildJobs, private readonly projects?: WorkspaceProjects) {
		definitions = [...definitions, ...STUDIO_UI_TOOLS];
		this.names = new Set(definitions.map(tool => tool.name));
		this.tools = [...MANAGEMENT_TOOLS, ...HEADLESS_TOOLS, ...BUILD_TOOLS, ...(projects === undefined ? [] : PROJECT_TOOLS), ...definitions.map(tool => ({ name: tool.name, description: tool.description, annotations: tool.annotations,
			inputSchema: { ...tool.inputSchema, type: 'object' as const,
				properties: { toolContext: { type: 'string', description: 'Context returned by studio_open_context.' }, ...tool.inputSchema.properties },
				required: ['toolContext', ...tool.inputSchema.required] } }))];
	}

	/** Host, Origin and bearer capability are authorized by the existing server before this call. */
	public async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
		if (this.closing) { response.writeHead(503).end('Studio MCP is shutting down'); return; }
		const id = request.headers['mcp-session-id'] as string | undefined;
		if (id !== undefined) {
			const client = this.clients.get(id);
			if (!client) { response.writeHead(404).end('MCP session has ended'); return; }
			await client.transport.handleRequest(request, response);
			return;
		}
		if (request.method !== 'POST') { response.writeHead(400).end('Initialize an MCP session first'); return; }
		// The low-level Server accepts our existing JSON Schemas and domain decoders:
		// no second Zod schema/catalog that can drift from the embedded agent tools.
		const server = new Server({ name: 'bmsx-studio', version: '1.0.0' }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });
		const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: randomUUID,
			onsessioninitialized: id => { this.clients.set(id, client); } });
		const client: Client = { server, transport, contexts: new Map(), lifetime: new AbortController() };
		server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: this.tools }));
		server.setRequestHandler(CallToolRequestSchema, (request, extra) => this.call(client, request.params.name,
			request.params.arguments ?? {}, AbortSignal.any([extra.signal, client.lifetime.signal])));
		server.onclose = () => {
			client.lifetime.abort(new Error('MCP client disconnected'));
			for (const [id, context] of client.contexts) this.release(client, id, context);
			if (transport.sessionId !== undefined) this.clients.delete(transport.sessionId);
		};
		await server.connect(transport);
		try { await transport.handleRequest(request, response); }
		finally { if (transport.sessionId === undefined) await server.close(); }
	}

	private async call(client: Client, name: string, input: Record<string, unknown>, signal: AbortSignal): Promise<CallToolResult> {
		try {
			signal.throwIfAborted();
			if (name === 'studio_start_headless') {
				const { requestId, target } = decodeTargetRequest(input);
				return toolResult({ success: true, data: await this.sessions.startHeadless(requestId, target) });
			}
			if (name === 'studio_close_headless') {
				if (typeof input.session !== 'string') throw new Error('session must identify a listed headless Studio');
				if (input.discardUnsaved !== true && input.discardUnsaved !== false) throw new Error('Specify discardUnsaved: true or false');
				return toolResult({ success: true, data: await this.sessions.closeHeadless(input.session, input.discardUnsaved) });
			}
			if (name === 'studio_create_cartridge' && this.projects !== undefined) {
				return toolResult({ success: true, data: await this.projects.createCartridge(decodeCartridgeTarget(input.target)) });
			}
			if (BUILD_TOOLS.some(tool => tool.name === name)) return toolResult({ success: true, data: await callBuildTool(this.builds, name, input, signal) });
			if (name === 'studio_list_sessions') return toolResult({ success: true, data: { sessions: this.sessions.list() } });
			if (name === 'studio_open_context') {
				if (typeof input.session !== 'string') throw new Error('session must be a listed Studio session ID');
				const id = randomUUID(), context: Context = { session: input.session, lifetime: new AbortController() };
				client.contexts.set(id, context);
				try {
					const result = await this.sessions.invoke(context.session, { type: 'open', context: id }, signal);
					if (!result.success) this.release(client, id, context);
					return toolResult(result);
				} catch (error) { this.release(client, id, context); throw error; }
			}
			if (typeof input.toolContext !== 'string') throw new Error('toolContext must be returned by studio_open_context');
			const context = client.contexts.get(input.toolContext);
			if (!context) throw new Error('This context does not belong to this MCP session or has closed');
			if (name === 'studio_close_context') {
				this.release(client, input.toolContext, context);
				return toolResult({ success: true, data: { toolContext: input.toolContext, status: 'closed' } });
			}
			const operationSignal = AbortSignal.any([signal, context.lifetime.signal]);
			if (name === 'studio_read_review' || name === 'studio_resolve_review') {
				if (typeof input.review !== 'string') throw new Error('review must be returned by a proposal');
				if (name === 'studio_resolve_review') {
					if (input.decision !== 'apply' && input.decision !== 'discard') throw new Error('decision must be apply or discard');
					return toolResult(await this.sessions.invoke(context.session, { type: 'resolve-review', context: input.toolContext,
						review: input.review, decision: input.decision }, operationSignal));
				}
				return toolResult(await this.sessions.invoke(context.session, { type: 'review', context: input.toolContext, review: input.review }, operationSignal));
			}
			if (!this.names.has(name)) throw new Error(`Unknown Studio tool: ${name}`);
			const { toolContext: id, ...argumentsValue } = input;
			return toolResult(await this.sessions.invoke(context.session, { type: 'call', context: id as string, name, arguments: argumentsValue }, operationSignal));
		} catch (error) { return { isError: true, content: [{ type: 'text', text: String(error) }] }; }
	}

	private release(client: Client, id: string, context: Context): void {
		client.contexts.delete(id);
		context.lifetime.abort(new Error('Studio tool context closed'));
		this.sessions.release(context.session, id);
	}

	public async close(): Promise<void> {
		this.closing = true;
		await Promise.all(Array.from(this.clients.values(), client => client.server.close()));
	}
}

/** MCP content blocks, not base64 pasted into tool prose. */
function toolResult(result: StudioToolResult): CallToolResult {
	if (result.success === false) return { isError: true, content: [{ type: 'text', text: result.error }] };
	// MCP structured content is an object; the result field also carries domain arrays.
	const structuredContent = { result: result.data };
	const content: CallToolResult['content'] = [{ type: 'text', text: JSON.stringify(structuredContent) }];
	if (result.images !== undefined) for (const image of result.images) content.push({ type: 'image', ...imageDataUrlContent(image) });
	return { content, structuredContent, isError: false };
}
