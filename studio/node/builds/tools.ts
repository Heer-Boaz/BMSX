import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { resolveRootedPath } from '../../server/rooted_path.mjs';
import { decodeRequestId, decodeTargetRequest } from './api';
import { cartridgeOutput, type StudioBuildJobs } from './jobs';

const execute = promisify(execFile);
const id = { type: 'string', description: 'The caller-created request UUID. Reuse it to reconcile uncertain admission; do not create another build.' };
export const BUILD_TOOLS = [
	{ name: 'studio_build_targets', description: 'List saved cartridge build targets. Does not require a Studio window, agent account or toolContext.',
		inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false }, annotations: { readOnlyHint: true } },
	{ name: 'studio_build_cart', description: 'Run the project build command on SAVED workspace files. The project controls optimization. Runs on the existing workspace server independently of this MCP request or window. Writes dist/ without changing any live session. For edits to existing Lua modules use studio_reboot_runtime in the existing session instead. Inspect with studio_read_build after a lost response; never blindly resubmit with a different ID.',
		inputSchema: { type: 'object', properties: { requestId: id, target: { type: 'string' } }, required: ['requestId', 'target'], additionalProperties: false } },
	{ name: 'studio_profile_cpu', description: 'Run bmsx-profile from the player installed alongside Studio on the current built ROM in a separate Node process. Returns the guest instruction and estimated base-cycle report, not host timings. No rebuild, live session or toolContext needed.',
		inputSchema: { type: 'object', properties: {
			target: { type: 'string', description: 'Cartridge shortname from studio_build_targets.' },
			ttlSeconds: { type: 'integer', minimum: 1, description: 'Virtual seconds (default 1, or 60 as a timeline deadline).' },
			inputTimeline: { type: 'string', description: 'Workspace-relative JSON replay. Capture events write screenshots beside the timeline.' },
		}, required: ['target'], additionalProperties: false } },
	{ name: 'studio_list_builds', description: 'In-memory jobs for this server session (up to 50). Completed jobs with output name the current files in dist/. For older or uncertain requests, use studio_read_build with the request ID. Do not busy-poll.',
		inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false }, annotations: { readOnlyHint: true } },
	{ name: 'studio_read_build', description: 'Reconcile one build by its original request ID. Requests expire when the server restarts or the job leaves the list. Optional log is bounded to 256 KiB, not a stream.',
		inputSchema: { type: 'object', properties: { requestId: id, log: { type: 'boolean' } }, required: ['requestId'], additionalProperties: false }, annotations: { readOnlyHint: true } },
	{ name: 'studio_cancel_build', description: 'Cancel an accepted build and await the project command and its children to stop. Does not undo files already written.',
		inputSchema: { type: 'object', properties: { requestId: id }, required: ['requestId'], additionalProperties: false } },
] satisfies Tool[];
export async function callBuildTool(jobs: StudioBuildJobs, name: string, input: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
	switch (name) {
		case 'studio_build_targets': return jobs.projects.targets();
		case 'studio_build_cart': return jobs.admit(decodeTargetRequest(input));
		case 'studio_profile_cpu': {
			const { target, inputTimeline, ttlSeconds } = input;
			if (typeof target !== 'string' || !(await jobs.projects.targets()).includes(target)) throw new Error('Unknown cartridge target');
			const cwd = jobs.projects.root;
			const args = ['--rom', join(jobs.outputDirectory, cartridgeOutput(target).cartridge)];
			if (ttlSeconds !== undefined) {
				if (!Number.isInteger(ttlSeconds) || Number(ttlSeconds) < 1) throw new Error('Expected positive integer ttlSeconds');
				args.push('--ttl', String(ttlSeconds));
			}
			if (inputTimeline !== undefined) args.push('--input-timeline', await resolveRootedPath(cwd, inputTimeline));
			// Resolve the player beside Studio. Only the working directory belongs to the cart.
			const executable = createRequire(import.meta.url).resolve('bmsx-player/bmsx-profile');
			const { stdout } = await execute(process.execPath, [executable, ...args], { cwd, signal, windowsHide: true });
			return { report: stdout };
		}
		case 'studio_list_builds': return jobs.snapshot();
		case 'studio_read_build': {
			const requestId = decodeRequestId(input.requestId), job = jobs.get(requestId);
			return { admitted: job !== undefined, job, log: input.log === true && job !== undefined ? jobs.log(requestId) : undefined };
		}
		case 'studio_cancel_build': return jobs.cancel(decodeRequestId(input.requestId));
		default: throw new Error(`Unknown build tool: ${name}`);
	}
}
