import { GAMEPAD_BUTTON_IDS } from 'bmsx-hosts/common/input/gamepad_buttons';
import { hidKeyUsageForCode } from 'bmsx-hosts/common/input/hid_keys';
import { INPUT_CONTROLLER_PAD_COUNT } from 'bmsx-machine/machine/devices/input/contracts';
import { decodeDebuggerToolRequest, STUDIO_DEBUGGER_TOOLS, type DebuggerToolRequest } from './debugger_tool_protocol';
import { decodeActorToolRequest, STUDIO_ACTOR_TOOLS, type ActorToolRequest } from './actor_tool_protocol';
import { StudioToolInputError, toolArguments } from './tool_input';
import { decodeTerminalToolRequest, STUDIO_TERMINAL_TOOLS, type TerminalToolRequest } from './terminal_tool_protocol';
import { decodeEventToolRequest, STUDIO_EVENT_TOOLS, type EventToolRequest } from './event_tool_protocol';
import { decodeGpuToolRequest, STUDIO_GPU_TOOLS, type GpuToolRequest } from './gpu_tool_protocol';
import { decodeGteToolRequest, STUDIO_GTE_TOOLS, type GteToolRequest } from './gte_tool_protocol';
import type { BootOperation } from '../execution/boot';

export type GameMove = { buttons: string[]; keys: string[]; frames: number };
export type RuntimeToolRequest =
	| ActorToolRequest
	| DebuggerToolRequest
	| TerminalToolRequest
	| EventToolRequest
	| GteToolRequest
	| GpuToolRequest
	| { name: 'studio_runtime_status' }
	| { name: 'studio_pause_runtime' | 'studio_resume_runtime' | 'studio_inspect_runtime' | 'studio_inspect_audio' | 'studio_capture_game' | 'studio_start_recording' | 'studio_stop_recording' | 'studio_reboot_runtime'; target: string }
	| { name: 'studio_play'; player: number; moves: GameMove[]; until?: string; limit: number }
	| { name: 'studio_step_frames'; target: string; direction: -1 | 1; count: number }
	| { name: 'studio_seek_history'; target: string; cycles: number }
	| { name: 'studio_finish_history_review'; target: string; destination: 'here' | 'present' }
	| { name: 'studio_read_runtime_stack'; inspection: string; start: number; count: number }
	| { name: 'studio_read_frame_scopes'; frame: string }
	| { name: 'studio_read_runtime_values'; reference: string; start: number; count: number };
const NO_FIELDS: string[] = [];
const TARGET_FIELDS = ['target'];
const PLAY_FIELDS = ['moves', 'player', 'until', 'limit'];
/** 30 seconds of play at 60 frames a second. */
const UNTIL_LIMIT = 1800;
const BUTTONS: readonly string[] = GAMEPAD_BUTTON_IDS;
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
	{ name: 'studio_reboot_runtime', description: 'Recompile existing Lua modules and reset the game in this session. Use the runtime target from studio_runtime_status, not the cartridge shortname. Rereads workspace files even after studio_read_source. Unsaved Studio edits at request time take precedence. No Save, ROM build or asset reload. A reset discards gameplay and history and leaves execution paused. Check result.status and result.reset, then use studio_step_frames or studio_resume_runtime to run the game. Open a fresh tool context on this session for new source receipts.', inputSchema: TARGET_SCHEMA },
	{ name: 'studio_play', description: 'Play a headless game and see the final screenshot in one call. Pauses automatically and stays paused. No runtime target or UI capture needed. A cart fault stops play; fault has its message and source location. Finish history review first. console says what it is doing: cart, bios (loading the cart, or its monitor opening), faulted, stopped at the debugger, reviewing history, pending or failed.',
		inputSchema: { type: 'object', properties: {
			moves: { type: 'string', description: `Buttons and keyboard keys held together, or wait (nothing held), then a positive video frame count. Example: down 2 wait 42 a 2 wait 200. No implicit gaps. For a chord use right a 12 or ShiftLeft Digit3 2. Case-sensitive. Buttons: ${BUTTONS.join(' ')}. Keys: KeyboardEvent.code. Keys reach only the game, not Studio shortcuts.` },
			until: { type: 'string', description: 'Lua expression in the cart context, e.g. story.text_done. After the moves, if any, the game plays on with nothing held until this is true, checked before each frame. The result has untilFrames, the frames that took. A Lua error stops play and is in luaError. An object that may not exist yet, as after a reboot, needs a check first: text and not text:is_typing(). Still false after limit frames ends the call with status until-not-met and the screenshot; call again with the same until to wait on. The expression runs on a copy: it cannot change the game, its timing or its history.' },
			limit: { type: 'integer', description: 'Frames until may play before it gives up. Raise it for a wait you know is longer.', minimum: 1, default: UNTIL_LIMIT },
			player: { type: 'integer', description: 'Gamepad for the buttons. Keys always use the one keyboard.', minimum: 1, maximum: INPUT_CONTROLLER_PAD_COUNT, default: 1 },
		}, required: NO_FIELDS, additionalProperties: false } },
	{ name: 'studio_step_frames', description: 'Advance or rewind an explicit number of physical video boundaries on the authoring target. Awaits completed/stopped/interrupted/replaced/failed outcome with actual before/after cycles and video ticks; not merely command acceptance. Keeps the target paused and preserves recorded input/future. Forward stepping beyond the recording end executes live input. Stops at retained-history start, debugger stop or guest fault. Not source/instruction stepping or a guarantee that gameplay ran once per video tick. No polling is needed; request cancellation or context retirement cancels owned navigation.',
		inputSchema: { type: 'object', properties: { target: { type: 'string' }, direction: { type: 'string', enum: ['forward', 'backward'] }, count: { type: 'integer', minimum: 1 } }, required: STEP_FIELDS, additionalProperties: false } },
	{ name: 'studio_seek_history', description: 'Seek within the authoring target\'s retained cycle range from studio_runtime_status.history. Selects the retained video boundary at or before the requested cycles; returns requested and actual positions after reconstruction settles. Rejects cycles outside retention rather than silently clamping. Preserves the recorded future and leaves review paused. Awaits completion or an explicit stop/interruption/failure; do not poll.',
		inputSchema: { type: 'object', properties: { target: { type: 'string' }, cycles: { type: 'integer', minimum: 0 } }, required: SEEK_FIELDS, additionalProperties: false } },
	{ name: 'studio_finish_history_review', description: 'Explicitly leave a settled history review on the authoring target, keeping it user-paused. destination=here accepts the currently inspected machine state and discards its recorded future; destination=present reconstructs the latest retained state and preserves that future. Neither starts live gameplay or takes an extra live frame. Use canFinishReview from studio_runtime_status.history. Awaits the actual transition, GPU work and any branch checkpoint, not command acceptance. Reports actual before/after cycles, video ticks and history even on interruption or failure. Cancellation before commit prevents the branch; completed physical effects are never rolled back. A return can stop at a debugger stop or guest fault. Continue/Step remains a separate explicit action. No polling is needed.',
		inputSchema: { type: 'object', properties: { target: { type: 'string' }, destination: { type: 'string', enum: ['here', 'present'] } }, required: REVIEW_FIELDS, additionalProperties: false } },
	{ name: 'studio_start_recording', description: 'Start recording the authoring game to MP4 with stereo game audio, before CRT and Studio overlays. Records new live frames including forward steps, not pauses or history review. Does not resume the game. Stop with studio_stop_recording.', inputSchema: TARGET_SCHEMA },
	{ name: 'studio_stop_recording', description: 'Stop and save the game recording. Returns file, frames and duration in seconds. Headless saves under .bmsx/recordings; a browser downloads the file.', inputSchema: TARGET_SCHEMA },
	{ name: 'studio_capture_game', description: 'See the retained completed game frame of a paused authoring target as an image. Awaits already admitted history readback, but rejects active execution, mutation or a target changed before capture. Native scanout size, after device quantization and before CRT/IDE overlays. Returns frame-publication cycles/video tick separately from the current machine observation: the last completed image can precede the stopped CPU. Does not run the guest, refresh the frame or capture the chat UI. Use on demand, not polling.', inputSchema: TARGET_SCHEMA },
	{ name: 'studio_runtime_status', description: 'Read the actual Studio authoring target identity, machine cycles/video tick, execution/inspection availability, retained-history range and latest ordinary Boot/Reboot operation. hostFrameFailure carries the original host diagnostic/stack separately from a guest fault, even when suspended inspection is unavailable. Operation outcomes are historical, not current project-file equality. No screenshot, guest execution or test-target attachment. Use on demand, not polling.',
		inputSchema: { type: 'object', properties: {}, required: NO_FIELDS, additionalProperties: false } },
	{ name: 'studio_pause_runtime', description: 'Pause the listed authoring target. The guest runs to the end of the active video frame (or to an earlier debugger or fault stop) and stops there; the result is that stopped position. Does not change other pause reasons. Leaves it user-paused after tool-context retirement. Refuses an active machine operation; does not interrupt Lua or rewind. Resume with studio_resume_runtime.', inputSchema: TARGET_SCHEMA },
	{ name: 'studio_resume_runtime', description: 'Play the listed authoring target from its current live position, like the Play button, and return its status as soon as execution is requested; gameplay then keeps running. Other pause reasons stay in place (paused can remain true). Refuses an active machine operation, a history review (use studio_finish_history_review), a debugger stop (use studio_resume_debugger) and a fault (use studio_reboot_runtime).', inputSchema: TARGET_SCHEMA },
	{ name: 'studio_inspect_runtime', description: 'Open a suspended inspection of the listed authoring target. Returns installed BIOS and active-cartridge global binding scopes (not separate cartridge global banks), plus actual debugger stop/fault information. Names come from installed symbols, not unsaved source. Does not execute Lua. Replaces this tool context\'s prior inspection; all frame/value references expire on execution, restore/reset or context retirement. Use studio_read_runtime_stack for the current CPU stack, studio_list_actors for actual cartlib World instances, and studio_read_runtime_values for globals/tables including Actor roots. Does not attach test targets or suspended coroutines.', inputSchema: TARGET_SCHEMA },
	{ name: 'studio_inspect_audio', description: 'Read the APU voices that are active on the listed authoring target now, from the machine\'s own state: per slot paused, loop (modeBits, kind none/forward/ping-pong as the APU runs it, start/end in source frames, exited), frames, position (in source frames), rate step (Q16), source sample rate, gain (Q12) and pan (Q14 left/right). source is square (a generated wave, no memory) or sample with memory rom or sample-ram, the address as programmed (aligned as the APU aligns it), format, inRange, for sample-ram ramOffset (the address masked to sample RAM, where reads wrap), and for ROM the narrowest installed asset that holds the address (rom, type, id, byte offset). The two voices of a stereo sound read one payload at different offsets. Music notes play instrument waves from a bin asset; which score plays is Lua state, see studio_evaluate_lua. Sample RAM has no asset: only its address is known. Also cycles, sampleSequence and the music/live command queue counts. Works paused or running, at the current machine position (also in a history review); catches the APU up to that cycle as a register read does. No observation, history, register writes or guest execution.', inputSchema: TARGET_SCHEMA },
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
		case 'studio_play': {
			const { moves, player = 1, until, limit = UNTIL_LIMIT } = toolArguments(input, PLAY_FIELDS, NO_FIELDS);
			if (!Number.isSafeInteger(player) || (player as number) < 1 || (player as number) > INPUT_CONTROLLER_PAD_COUNT) {
				throw new StudioToolInputError(`Choose player 1–${INPUT_CONTROLLER_PAD_COUNT}.`);
			}
			if (until !== undefined && (typeof until !== 'string' || !until.trim())) throw new StudioToolInputError('until must be a Lua expression, e.g. story.text_done');
			if (!Number.isSafeInteger(limit) || (limit as number) < 1) throw new StudioToolInputError('limit must be a positive frame count');
			if (moves === undefined ? until === undefined : typeof moves !== 'string' || !moves.trim()) throw new StudioToolInputError('Supply moves, e.g. a 2 wait 30, or until');
			const words = moves === undefined ? [] : (moves as string).trim().split(/\s+/);
			const sequence: GameMove[] = [];
			for (let i = 0; i < words.length;) {
				const buttons: string[] = [], keys: string[] = [];
				if (words[i] === 'wait') ++i;
				else {
					for (; i < words.length && !/^[0-9]/.test(words[i]); ++i) {
						if (BUTTONS.includes(words[i])) buttons.push(words[i]);
						else if (hidKeyUsageForCode(words[i]) >= 0) keys.push(words[i]);
						else throw new StudioToolInputError(`Unknown button or key "${words[i]}". Buttons are lowercase (a, right); keys use KeyboardEvent.code (ShiftLeft, Digit3, ArrowRight).`);
					}
					if (!buttons.length && !keys.length) throw new StudioToolInputError(`Expected a button, key or wait, got "${words[i]}".`);
				}
				const frames = Number(words[i]);
				if (!/^[0-9]+$/.test(words[i]) || !Number.isSafeInteger(frames) || frames < 1) {
					throw new StudioToolInputError(`Expected a positive frame count after "${words[i - 1]}".`);
				}
				++i;
				sequence.push({ buttons, keys, frames });
			}
			return { name, player: player as number, moves: sequence, until: until as string | undefined, limit: limit as number };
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
		case 'studio_reboot_runtime':
		case 'studio_pause_runtime':
		case 'studio_resume_runtime':
		case 'studio_start_recording':
		case 'studio_stop_recording':
		case 'studio_capture_game':
		case 'studio_inspect_audio':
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
