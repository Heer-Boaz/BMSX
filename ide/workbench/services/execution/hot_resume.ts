import type { RuntimeDebuggerExecutionContext } from '../../../runtime/debugger_plans';
import type { LuaTextModelSourceSnapshot } from '../working_copy/lua_sources';

export type HotResumeResult =
	| { readonly status: 'completed'; readonly applied: true }
	| { readonly status: 'rejected'; readonly applied: false; readonly phase: 'admission' | 'build' | 'relocation'; readonly error: unknown }
	| { readonly status: 'failed'; readonly applied: boolean; readonly error: unknown }
	| { readonly status: 'faulted'; readonly applied: boolean; readonly sequence: number }
	| { readonly status: 'cancelled'; readonly applied: boolean; readonly reason: 'interrupted' | 'machine-reset' | 'shutdown' | 'plan-discarded' };

export type HotResumeAdmissionResult =
	| { readonly status: 'accepted'; readonly mode: 'applied' | 'deferred' }
	| { readonly status: 'not-admitted'; readonly result: HotResumeResult };

export type HotResumeStatus = 'queued' | 'building' | 'waiting-for-user' | 'installing' | 'initializing' | HotResumeResult['status'];

export interface HotResumeOperation {
	readonly id: number;
	readonly sourceSnapshots: readonly LuaTextModelSourceSnapshot[];
	readonly status: HotResumeStatus;
	readonly applied: boolean;
	readonly result: HotResumeResult | null;
	readonly admission: Promise<HotResumeAdmissionResult>;
	readonly completion: Promise<HotResumeResult>;
}

// No live installation until relocation can use guest-owned continuations.
export class HotResumeService {
	public readonly acceptingRequests = false;
	public latestOperation: HotResumeOperation | null = null;
	private serial = 0;

	public resume(_context: RuntimeDebuggerExecutionContext = 'game', signal?: AbortSignal): HotResumeOperation {
		signal?.throwIfAborted();
		const result = { status: 'rejected', applied: false, phase: 'admission',
			error: new Error('Hot Resume is unavailable for guest-owned continuations. Use Boot/Reboot to run the edited sources.') } as const;
		return this.latestOperation = {
			id: ++this.serial, sourceSnapshots: [], status: result.status, applied: false, result,
			admission: Promise.resolve({ status: 'not-admitted', result }), completion: Promise.resolve(result),
		};
	}
}
