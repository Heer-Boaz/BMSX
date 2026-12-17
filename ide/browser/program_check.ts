import type { IDisposable } from '../common/lifecycle';
import type { LuaDiagnostic } from '../../toolchain/ts/lua/errors';
import type { ProgramCheck } from '../runtime/program_check';
import { ProgramCheckRequests, type ProgramCheckEngine, type ProgramCheckReply } from '../workbench/services/diagnostics/program_check_engine';

/** Owns the supplied native Worker, including its pending check on failure/close. */
export class BrowserProgramCheckEngine implements ProgramCheckEngine, IDisposable {
	private readonly requests: ProgramCheckRequests;

	public constructor(private readonly worker: Worker) {
		this.requests = new ProgramCheckRequests(request => worker.postMessage(request));
		worker.onmessage = (event: MessageEvent<ProgramCheckReply>) => this.requests.accept(event.data);
		worker.onerror = event => {
			event.preventDefault();
			this.terminate(new Error('Program check worker failed to load or execute', { cause: event.error }));
		};
		worker.onmessageerror = () => this.terminate(new Error('Program check worker reply could not be deserialized'));
	}

	public check(check: ProgramCheck, systemRom: Uint8Array | null): Promise<readonly LuaDiagnostic[]> { return this.requests.check(check, systemRom); }
	public dispose(): void { this.terminate(new Error('Program check worker disposed')); }

	private terminate(error: Error): void {
		this.worker.onmessage = this.worker.onerror = this.worker.onmessageerror = null;
		this.worker.terminate();
		this.requests.fail(error);
	}
}
