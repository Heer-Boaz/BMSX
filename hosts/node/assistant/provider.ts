import type { AssistantAccount, AssistantConfiguration, AssistantEvent, AssistantHistoryPage, AssistantLoginMethod, AssistantModelSelection,
	AssistantModels, AssistantReviewUpdate, AssistantSourceReference, AssistantToolResult, AssistantTranscriptPage, AssistantUsage } from '../../common/assistant_protocol';

/** A JSON value crossing the provider boundary: tool schemas, tool arguments and external protocol data. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type AssistantTool = { name: string; description: string; inputSchema: Json };
export type AssistantToolCall = { tool: string; arguments: Json };
/** The Studio HTTP API itself owns admission, tool routing and the host browser opener. */
export type AssistantProviderEvent = Exclude<AssistantEvent, { type: 'connected' | 'tool-request' | 'tool-cancelled' | 'login-open-failed' }>;
export type AssistantProviderOptions = {
	signal: AbortSignal;
	tools: readonly AssistantTool[];
	executeTool: (call: AssistantToolCall, signal: AbortSignal) => Promise<AssistantToolResult>;
	onEvent: (event: AssistantProviderEvent) => void;
};

/** One owned provider conversation, as the Studio HTTP API drives it. */
export interface AssistantProvider {
	readonly configuration: AssistantConfiguration;
	readonly accountUsage: AssistantUsage;
	readonly models: { list(): Promise<AssistantModels> };
	readonly closed: Promise<unknown>;
	readAccount(): Promise<AssistantAccount>;
	startTurn(prompt: string, reviews: readonly AssistantReviewUpdate[], queued?: boolean, references?: readonly AssistantSourceReference[], images?: readonly string[]): Promise<string>;
	steer(turnId: string, prompt: string, reviews: readonly AssistantReviewUpdate[], references?: readonly AssistantSourceReference[], images?: readonly string[]): Promise<string>;
	enqueue(prompt: string, reviews: readonly AssistantReviewUpdate[], references?: readonly AssistantSourceReference[], images?: readonly string[]): Promise<void>;
	updateQueued(id: string, prompt: string, references?: readonly AssistantSourceReference[], images?: readonly string[]): Promise<void>;
	deleteQueued(id: string): Promise<void>;
	listHistory(cursor?: string, search?: string): Promise<AssistantHistoryPage>;
	selectThread(id?: string): Promise<AssistantTranscriptPage | undefined>;
	readOlder(cursor: string): Promise<AssistantTranscriptPage>;
	configure(selection: AssistantModelSelection): Promise<void>;
	interrupt(): Promise<void>;
	startLogin(method: AssistantLoginMethod): Promise<void>;
	cancelLogin(): Promise<void>;
	signOut(): Promise<void>;
	setEventStreamPaused(paused: boolean): void;
	close(): Promise<unknown>;
}
export type AssistantProviderFactory = (options: AssistantProviderOptions) => Promise<AssistantProvider>;
