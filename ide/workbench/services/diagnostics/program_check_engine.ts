import type { IDisposable } from '../../../common/lifecycle';
import type { LuaDiagnostic } from '../../../../toolchain/ts/lua/errors';
import type { ProgramCheck } from '../../../runtime/program_check';

/** A check, and the system ROM a cart links against when the worker does not hold it yet. */
export type ProgramCheckRequest = { readonly check: ProgramCheck; readonly systemRom?: Uint8Array };
/** The problems of the open documents, or the internal fault the compiler hit. */
export type ProgramCheckReply = { readonly diagnostics: readonly LuaDiagnostic[] } | { readonly fault: string };

/** Compiles a program off the UI thread for the Studio's problems; one check at a time. */
export interface ProgramCheckEngine {
	check(check: ProgramCheck, systemRom: Uint8Array | null): Promise<readonly LuaDiagnostic[]>;
}

export type ProgramCheckEngineFactory = () => ProgramCheckEngine & IDisposable;

type PendingCheck = { resolve: (diagnostics: readonly LuaDiagnostic[]) => void; reject: (error: unknown) => void };

/** The request ownership the browser and Node transports share: one check in flight, the system ROM sent once per image. */
export class ProgramCheckRequests {
	private pending: PendingCheck | undefined;
	private sentSystemRom: Uint8Array | null = null;
	private terminalError: Error | undefined;

	public constructor(private readonly send: (request: ProgramCheckRequest) => void) {}

	public check(check: ProgramCheck, systemRom: Uint8Array | null): Promise<readonly LuaDiagnostic[]> {
		if (this.terminalError !== undefined) return Promise.reject(this.terminalError);
		const request: ProgramCheckRequest = systemRom === null || systemRom === this.sentSystemRom ? { check } : { check, systemRom };
		if (systemRom !== null) this.sentSystemRom = systemRom;
		return new Promise((resolve, reject) => {
			this.pending = { resolve, reject };
			this.send(request);
		});
	}

	public accept(reply: ProgramCheckReply): void {
		const pending = this.pending!;
		this.pending = undefined;
		if ('fault' in reply) pending.reject(new Error(`Internal compiler error: ${reply.fault}`));
		else pending.resolve(reply.diagnostics);
	}

	public fail(error: Error): void {
		if (this.terminalError !== undefined) return;
		this.terminalError = error;
		this.pending?.reject(error);
		this.pending = undefined;
	}
}
