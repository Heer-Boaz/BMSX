import type { Worker } from 'node:worker_threads';
import type { IDisposable } from '../common/lifecycle';
import type { LuaDiagnostic } from 'bmsx-sdk/toolchain/ts/lua/errors';
import type { ProgramCheck } from '../runtime/program_check';
import { ProgramCheckRequests, type ProgramCheckEngine, type ProgramCheckReply } from '../workbench/services/diagnostics/program_check_engine';

/** Node's real thread owns termination, including its pending check. */
export class NodeProgramCheckEngine implements ProgramCheckEngine, IDisposable {
	private readonly requests: ProgramCheckRequests;

	public constructor(private readonly worker: Worker) {
		this.requests = new ProgramCheckRequests(request => worker.postMessage(request));
		worker.on('message', (reply: ProgramCheckReply) => this.requests.accept(reply));
		worker.on('error', error => this.terminate(new Error('Program check thread failed to load or execute', { cause: error })));
		worker.on('messageerror', error => this.terminate(new Error('Program check thread reply could not be deserialized', { cause: error })));
		worker.on('exit', code => this.requests.fail(new Error(`Program check thread exited (${code})`)));
	}

	public check(check: ProgramCheck, systemRom: Uint8Array | null): Promise<readonly LuaDiagnostic[]> { return this.requests.check(check, systemRom); }
	public dispose(): void { this.terminate(new Error('Program check thread disposed')); }

	private terminate(error: Error): void {
		this.worker.removeAllListeners('message');
		this.requests.fail(error);
		void this.worker.terminate();
	}
}
