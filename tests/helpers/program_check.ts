import { Worker } from 'node:worker_threads';
import { resolve } from 'node:path';
import { NodeProgramCheckEngine } from '../../ide/node/program_check';
import type { ProgramCheckEngineFactory } from '../../ide/workbench/services/diagnostics/program_check_engine';

/**
 * The Studio's program checks on a real Node thread: the worker the area runner compiles with the
 * tests, or for tests run from source the entry that loads through the loader the thread inherits.
 */
export const createTestProgramCheckEngine: ProgramCheckEngineFactory = () =>
	new NodeProgramCheckEngine(new Worker(process.env.BMSX_PROGRAM_CHECK_WORKER ?? resolve('ide/node/program_check_worker.mjs')));
