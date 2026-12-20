import { readBlua32BiosImports, type Blua32BiosImports } from 'bmsx-sdk/toolchain/ts/rompack/blua32_bios_imports';
import type { ProgramCheckReply, ProgramCheckRequest } from '../workbench/services/diagnostics/program_check_engine';
import { checkProgram } from './program_check';

/** The worker side of a program check: it keeps the BIOS imports of the last system ROM it was sent. */
export function createProgramCheckWorker(): (request: ProgramCheckRequest) => ProgramCheckReply {
	let bios: Blua32BiosImports | null = null;
	return request => {
		if (request.systemRom !== undefined) bios = readBlua32BiosImports(request.systemRom);
		// disable-next-line silent_catch_fallback_pattern -- an internal fault travels to the Studio, which reports it.
		try { return { diagnostics: checkProgram(request.check, bios!) }; } catch (error) {
			return { fault: error instanceof Error ? error.stack ?? error.message : String(error) };
		}
	};
}
