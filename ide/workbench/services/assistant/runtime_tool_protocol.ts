import { decodeDebuggerToolRequest, STUDIO_DEBUGGER_TOOLS, type DebuggerToolRequest } from './debugger_tool_protocol';
import { decodeActorToolRequest, STUDIO_ACTOR_TOOLS, type ActorToolRequest } from './actor_tool_protocol';
import { StudioToolInputError, toolArguments } from './tool_input';
import { decodeTerminalToolRequest, STUDIO_TERMINAL_TOOLS, type TerminalToolRequest } from './terminal_tool_protocol';
import { decodeEventToolRequest, STUDIO_EVENT_TOOLS, type EventToolRequest } from './event_tool_protocol';
import { decodeGpuToolRequest, STUDIO_GPU_TOOLS, type GpuToolRequest } from './gpu_tool_protocol';
import { decodeGteToolRequest, STUDIO_GTE_TOOLS, type GteToolRequest } from './gte_tool_protocol';
import type { BootOperation } from '../execution/boot';
import type { HotResumeOperation } from '../execution/hot_resume';

export type RuntimeToolRequest =
	| ActorToolRequest
	| DebuggerToolRequest
	| TerminalToolRequest
	| EventToolRequest
	| GteToolRequest
	| GpuToolRequest
	| { name: 'studio_runtime_status' }
	| { name: 'studio_pause_runtime' | 'studio_inspect_runtime' | 'studio_capture_game' | 'studio_reboot_runtime' | 'studio_hot_resume'; target: string }
	| { name: 'studio_step_frames'; target: string; direction: -1 | 1; count: number }
	| { name: 'studio_seek_history'; target: string; cycles: number }
	| { name: 'studio_finish_history_review'; target: string; destination: 'here' | 'present' }
	| { name: 'studio_read_runtime_stack'; inspection: string; start: number; count: number }
	| { name: 'studio_read_frame_scopes'; frame: string }
	| { name: 'studio_read_runtime_values'; reference: string; start: number; count: number };
const NO_FIELDS: string[] = [];
const TARGET_FIELDS = ['target'];
const STEP_FIELDS = ['target', 'direction', 'count'];
const SEEK_FIELDS = ['target', 'cycles'];
const REVIEW_FIELDS = ['target', 'destination'];
const VALUES_FIELDS = ['reference', 'start', 'count'];
const STACK_FIELDS = ['inspection', 'start', 'count'];
const FRAME_FIELDS = ['frame'];
const TARGET_SCHEMA = { type: 'object', properties: { target: { type: 'string' } }, required: TARGET_FIELDS, additionalProperties: false };

export const STUDIO_RUNTIME_TOOLS = [
	...STUDIO_ACTOR_TOOLS,
	...STUDIO_TERMINAL_TOOLS,
	...STUDIO_DEBUGGER_TOOLS,
	...STUDIO_EVENT_TOOLS,
	...STUDIO_GTE_TOOLS,
	...STUDIO_GPU_TOOLS,
	{ name: 'studio_hot_resume', description: 'Build and admit current Lua working copies through ordinary Hot Resume, preserving relocatable live state instead of physically resetting the game. Rejects unsupported edits rather than rebooting. Does not Save, rebuild assets, approve reviews, close the IDE or resume unrestricted gameplay. Returns after build/relocation admission, with operation ID, captured document versions, applied flag and actual completion if already available. The ordinary debugger scheduler runs any supervisor-return/init plan behind the workbench and stops before gameplay; init breakpoints remain active and can be continued with studio_resume_debugger. waiting-for-user/initializing are NOT completed: read studio_runtime_status.hotResume for the outcome. Frame/history navigation is unavailable during this mutation. Request cancellation prevents queued admission; an admitted physical plan remains workspace-owned on disconnect. History is retired at installation/supervisor admission. Use on explicit request, never as a retry loop.', inputSchema: TARGET_SCHEMA },
	{ name: 'studio_reboot_runtime', description: 'Build/install current Lua program sources and physically reset this authoring target using the ordinary Studio Reboot service. Destructive to current gameplay state and retained history; this is NOT Hot Resume. Captures all retained writable program documents at admission, then reads remaining workspace source overrides. Later typing does not enter this build. Does not Save, approve a review, rebuild YAML assets, close the IDE or resume gameplay. Returns the actual build rejection, infrastructure failure, cancellation or physical reset, including captured document versions and whether installation/reset occurred. Reset is NOT successful game initialization or a passing test: inspect installed debug source, then use explicit debugger/frame execution or run an isolated scenario. Stop before installation prevents the queued reset; completed effects are never rolled back. Use on explicit request, not polling.', inputSchema: TARGET_SCHEMA },
	{ name: 'studio_step_frames', description: 'Advance or rewind an explicit number of physical video boundaries on the authoring target. Awaits completed/stopped/interrupted/replaced/failed outcome with actual before/after cycles and video ticks; not merely command acceptance. Keeps the target paused and preserves recorded input/future. Forward stepping beyond the recording end executes live input. Stops at retained-history start, debugger stop or guest fault. Not source/instruction stepping or a guarantee that gameplay ran once per video tick. No polling is needed; request cancellation or context retirement cancels owned navigation.',
		inputSchema: { type: 'object', properties: { target: { type: 'string' }, direction: { type: 'string', enum: ['forward', 'backward'] }, count: { type: 'integer', minimum: 1 } }, required: STEP_FIELDS, additionalProperties: false } },
	{ name: 'studio_seek_history', description: 'Seek within the authoring target\'s retained cycle range from studio_runtime_status.history. Selects the retained video boundary at or before the requested cycles; returns requested and actual positions after reconstruction settles. Rejects cycles outside retention rather than silently clamping. Preserves the recorded future and leaves review paused. Awaits completion or an explicit stop/interruption/failure; do not poll.',
		inputSchema: { type: 'object', properties: { target: { type: 'string' }, cycles: { type: 'integer', minimum: 0 } }, required: SEEK_FIELDS, additionalProperties: false } },
	{ name: 'studio_finish_history_review', description: 'Explicitly leave a settled history review on the authoring target, keeping it user-paused. destination=here accepts the currently inspected machine state and discards its recorded future; destination=present reconstructs the latest retained state and preserves that future. Neither starts live gameplay or takes an extra live frame. Use canFinishReview from studio_runtime_status.history. Awaits the actual transition, GPU work and any branch checkpoint, not command acceptance. Reports actual before/after cycles, video ticks and history even on interruption or failure. Cancellation before commit prevents the branch; completed physical effects are never rolled back. A return can stop at a debugger stop or guest fault. Continue/Step remains a separate explicit action. No polling is needed.',
		inputSchema: { type: 'object', properties: { target: { type: 'string' }, destination: { type: 'string', enum: ['here', 'present'] } }, required: REVIEW_FIELDS, additionalProperties: false } },
	{ name: 'studio_capture_game', description: 'See the retained completed game frame of a paused authoring target as an image. Awaits already admitted history readback, but rejects active execution, mutation or a target changed before capture. Native scanout size, after device quantization and before CRT/IDE overlays. Returns frame-publication cycles/video tick separately from the current machine observation: the last completed image can precede the stopped CPU. Does not run the guest, refresh the frame or capture the chat UI. Use on demand, not polling.', inputSchema: TARGET_SCHEMA },
	{ name: 'studio_runtime_status', description: 'Read the actual Studio authoring target identity, machine cycles/video tick, execution/inspection availability, retained-history range and latest ordinary Boot/Reboot and Hot Resume operations. hostFrameFailure carries the original host diagnostic/stack separately from a guest fault, even when suspended inspection is unavailable. Operation outcomes are historical, not current project-file equality. No screenshot, guest execution or test-target attachment. Use on demand, not polling.',
		inputSchema: { type: 'object', properties: {}, required: NO_FIELDS, additionalProperties: false } },
	{ name: 'studio_pause_runtime', description: 'Pause the listed authoring target. The guest runs to the end of the active video frame (or to an earlier debugger or fault stop) and stops there; the result is that stopped position. Does not change other pause reasons. Leaves it user-paused after tool-context retirement. Refuses an active machine operation; does not interrupt Lua or rewind.', inputSchema: TARGET_SCHEMA },
	{ name: 'studio_inspect_runtime', description: 'Open a suspended inspection of the listed authoring target. Returns installed BIOS and active-cartridge global binding scopes (not separate cartridge global banks), plus actual debugger stop/fault information. Names come from installed symbols, not unsaved source. Does not execute Lua. Replaces this tool context\'s prior inspection; all frame/value references expire on execution, restore/reset or context retirement. Use studio_read_runtime_stack for the current CPU stack, studio_list_actors for actual cartlib World instances, and studio_read_runtime_values for globals/tables including Actor roots. Does not attach test targets or suspended coroutines.', inputSchema: TARGET_SCHEMA },
	{ name: 'studio_read_runtime_stack', description: 'Read a page of the current CPU thread\'s stack in an open suspended inspection. Top frame first; start is zero-based, count positive. Frames have stop-scoped handles, physical frame indices and inline depths; recursive invocations remain distinct. Source locations are one-based and refer to installed code, NOT dirty working copies. RAM functions without installed symbols remain instruction frames. This is the live suspended stack, not a retained fault stack or coroutine enumeration. Does not execute Lua.',
		inputSchema: { type: 'object', properties: { inspection: { type: 'string' }, start: { type: 'integer', minimum: 0 }, count: { type: 'integer', minimum: 1 } }, required: STACK_FIELDS, additionalProperties: false } },
	{ name: 'studio_read_frame_scopes', description: 'Read named locals/upvalue/static scopes for a frame handle from this inspection\'s stack. Use studio_read_runtime_values on their references. Locals use installed lexical/inline scopes and register liveness; unavailable locations are explicitly unavailable, not nil or guessed constants. Shadowed names retain distinct declaration ranges. Upvalues belong to the physical closure; an inline frame has no separate closure. Static storage entries carry exact address words, not memory contents; struct types are explicit non-values. No Lua execution or frame-context evaluation.',
		inputSchema: { type: 'object', properties: { frame: { type: 'string' } }, required: FRAME_FIELDS, additionalProperties: false } },
	{ name: 'studio_read_runtime_values', description: 'Read a page from a scope/table reference in this tool context\'s current suspended inspection. Zero-based start, positive count. Values and table keys retain guest kinds; displays are not lookup keys. Local/upvalue entries carry isConst for the installed binding, independently of location availability; this does not freeze table contents. Tables expose stored entries only, without executing metamethods. Repeated/cyclic tables share a reference. Number displays preserve guest formatting. A page past the end is empty, not missing values. Expired references require a new inspection.',
		inputSchema: { type: 'object', properties: { reference: { type: 'string' }, start: { type: 'integer', minimum: 0 }, count: { type: 'integer', minimum: 1 } }, required: VALUES_FIELDS, additionalProperties: false } },
];

export function decodeRuntimeToolRequest(name: string, input: unknown): RuntimeToolRequest {
	switch (name) {
		case 'studio_event_history': case 'studio_read_events': case 'studio_seek_event': return decodeEventToolRequest(name, input);
		case 'studio_gpu_history': case 'studio_read_gpu_operations': case 'studio_read_gpu_words': case 'studio_seek_gpu_operation': return decodeGpuToolRequest(name, input);
		case 'studio_gte_history': case 'studio_read_gte_commands': case 'studio_seek_gte_command': return decodeGteToolRequest(name, input);
		case 'studio_list_actors': case 'studio_read_actor_tree': case 'studio_read_actor_node': case 'studio_list_actor_operations':
		case 'studio_actor_action': case 'studio_call_actor_method': case 'studio_actor_execution_status': case 'studio_control_actor': return decodeActorToolRequest(name, input);
		case 'studio_runtime_status': toolArguments(input, NO_FIELDS); return { name };
		case 'studio_read_runtime_stack': {
			const value = toolArguments(input, STACK_FIELDS);
			if (typeof value.inspection !== 'string' || !Number.isSafeInteger(value.start) || (value.start as number) < 0
				|| !Number.isSafeInteger(value.count) || (value.count as number) < 1) {
				throw new StudioToolInputError('Stack reads require an inspection, non-negative integer start and positive integer count');
			}
			return { name, inspection: value.inspection, start: value.start as number, count: value.count as number };
		}
		case 'studio_read_frame_scopes': {
			const value = toolArguments(input, FRAME_FIELDS);
			if (typeof value.frame !== 'string') throw new StudioToolInputError('Frame scopes require a handle from the current suspended stack');
			return { name, frame: value.frame };
		}
		case 'studio_step_frames': {
			const value = toolArguments(input, STEP_FIELDS);
			if (typeof value.target !== 'string' || value.direction !== 'forward' && value.direction !== 'backward'
				|| !Number.isSafeInteger(value.count) || (value.count as number) < 1) {
				throw new StudioToolInputError('Frame steps require the target, forward/backward direction and a positive integer count');
			}
			return { name, target: value.target, direction: value.direction === 'forward' ? 1 : -1, count: value.count as number };
		}
		case 'studio_seek_history': {
			const value = toolArguments(input, SEEK_FIELDS);
			if (typeof value.target !== 'string' || !Number.isSafeInteger(value.cycles) || (value.cycles as number) < 0) {
				throw new StudioToolInputError('History seek requires the target and non-negative integer machine cycles');
			}
			return { name, target: value.target, cycles: value.cycles as number };
		}
		case 'studio_finish_history_review': {
			const value = toolArguments(input, REVIEW_FIELDS);
			if (typeof value.target !== 'string' || value.destination !== 'here' && value.destination !== 'present') {
				throw new StudioToolInputError('Finishing history review requires the target and destination here/present');
			}
			return { name, target: value.target, destination: value.destination };
		}
		case 'studio_hot_resume':
		case 'studio_reboot_runtime':
		case 'studio_pause_runtime':
		case 'studio_capture_game':
		case 'studio_inspect_runtime': {
			const value = toolArguments(input, TARGET_FIELDS);
			if (typeof value.target !== 'string') throw new StudioToolInputError('target must be the listed Studio runtime handle');
			return { name, target: value.target };
		}
		case 'studio_read_runtime_values': {
			const value = toolArguments(input, VALUES_FIELDS);
			if (typeof value.reference !== 'string' || !Number.isSafeInteger(value.start) || (value.start as number) < 0
				|| !Number.isSafeInteger(value.count) || (value.count as number) < 1) {
				throw new StudioToolInputError('Runtime values require a reference, non-negative integer start and positive integer count');
			}
			return { name, reference: value.reference, start: value.start as number, count: value.count as number };
		}
		case 'studio_list_debug_sources': case 'studio_read_debug_source': case 'studio_set_breakpoints': case 'studio_resume_debugger':
			return decodeDebuggerToolRequest(name, input);
		default: return decodeTerminalToolRequest(name, input);
	}
}

/** Captured document versions and errors cross the tool wire, not compiled media or model objects. */
export function encodeBootOperation(operation: BootOperation) {
	const result = operation.result;
	return { operation: operation.id, kind: operation.kind, status: operation.status,
		capturedDocuments: operation.sourceSnapshots.map(({ contextId, path, version }) => ({ contextId, path, version })),
		result: result !== null && (result.status === 'failed' || result.status === 'rejected') ? { ...result, error: String(result.error) } : result };
}

export function encodeHotResumeOperation(operation: HotResumeOperation) {
	const result = operation.result;
	return { operation: operation.id, status: operation.status, applied: operation.applied,
		capturedDocuments: operation.sourceSnapshots.map(({ contextId, path, version }) => ({ contextId, path, version })),
		result: result !== null && (result.status === 'failed' || result.status === 'rejected') ? { ...result, error: String(result.error) } : result };
}
