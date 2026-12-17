import { parentPort } from 'node:worker_threads';
import { createProgramCheckWorker } from '../runtime/program_check_worker';
import type { ProgramCheckRequest } from '../workbench/services/diagnostics/program_check_engine';

// The Node thread entry of the Studio's program checks.
const handle = createProgramCheckWorker();
parentPort!.on('message', (request: ProgramCheckRequest) => parentPort!.postMessage(handle(request)));
