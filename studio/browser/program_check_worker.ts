import { createProgramCheckWorker } from '../runtime/program_check_worker';
import type { ProgramCheckReply, ProgramCheckRequest } from '../workbench/services/diagnostics/program_check_engine';

// The browser Worker entry of the Studio's program checks.
const handle = createProgramCheckWorker();
const scope = self as unknown as { onmessage: (event: MessageEvent<ProgramCheckRequest>) => void; postMessage(reply: ProgramCheckReply): void };
scope.onmessage = event => scope.postMessage(handle(event.data));
