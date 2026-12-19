import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { finished } from 'node:stream/promises';
import { join } from 'node:path';
import { romBuildFiles } from 'bmsx/toolchain/ts/rompack/build_manifest';
import { readRomCompanionFile } from 'cartlib/tools/exported_build';
import type { StudioBuildRequest } from '../../common/studio_builds';
import type { StudioBuildJobs } from './jobs';

import { BuildRequestError } from './errors';

/** The untrusted HTTP/MCP admission boundary. Internal producer/worker values need no DTO revalidation. */
export function buildRequestId(value: unknown): string {
	if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)) throw new BuildRequestError(400, 'requestId must be a UUID');
	return value;
}
export function decodeBuildRequest(value: Record<string, unknown>): StudioBuildRequest {
	const requestId = buildRequestId(value.requestId);
	if (typeof value.target !== 'string' || !/^[a-z0-9_-]+$/.test(value.target)) throw new BuildRequestError(400, 'Invalid cartridge target');
	if (value.debug !== true && value.debug !== false) throw new BuildRequestError(400, 'Specify debug: true or false');
	if (![0, 1, 2, 3].includes(value.optLevel as number)) throw new BuildRequestError(400, 'optLevel must be 0, 1, 2 or 3');
	return { requestId, target: value.target, debug: value.debug, optLevel: value.optLevel as 0 | 1 | 2 | 3 };
}
export function buildArtifactId(value: unknown): string {
	if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) throw new BuildRequestError(400, 'Invalid artifact ID');
	return value;
}

export async function handleBuildRequest(jobs: StudioBuildJobs, request: IncomingMessage, response: ServerResponse, url: URL, exportRoot: string): Promise<void> {
	try {
		const route = url.pathname.slice('/__bmsx__/builds'.length).split('/').filter(Boolean);
		let result: unknown;
		if (request.method === 'GET' && route.length === 0) result = jobs.snapshot();
		else if (request.method === 'GET' && route[0] === 'targets') result = await jobs.projects.targets();
		else if (route[0] === 'jobs') {
			const id = buildRequestId(route[1]);
			if (request.method === 'PUT' && route.length === 2) {
				if (request.headers['content-type'] !== 'application/json') throw new BuildRequestError(415, 'Expected application/json');
				const chunks: Buffer[] = []; let size = 0;
				for await (const chunk of request) { size += chunk.length; if (size > 4096) throw new BuildRequestError(413, 'Build request is too large'); chunks.push(chunk); }
				const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
				result = await jobs.admit(decodeBuildRequest({ ...input, requestId: id }));
			} else if (request.method === 'POST' && route[2] === 'cancel') result = await jobs.cancel(id);
			else if (request.method === 'GET' && route[2] === 'log') result = jobs.log(id);
			else if (request.method === 'GET' && route.length === 2) {
				result = jobs.get(id); if (result === undefined) throw new BuildRequestError(404, 'Build request not admitted');
			} else throw new BuildRequestError(405, 'Unsupported build operation');
		} else if (request.method === 'GET' && route[0] === 'exports') {
			// exports/<rom>/<file>: a file of the exported build in the ROM's companion folder.
			const rom = route.slice(1, -1).join('/'), name = route[route.length - 1];
			if (!/^(system\/)?[a-z0-9_-]+(\.debug)?\.rom$/.test(rom) || !/^[a-z0-9_-]+\.bin$/.test(name)) throw new BuildRequestError(400, 'Invalid ROM export');
			const file = await readRomCompanionFile(join(exportRoot, rom), name);
			if (file === null) throw new BuildRequestError(404, 'The exported build published no such file');
			response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }).end(file);
			return;
		} else if (request.method === 'GET' && route[0] === 'artifacts') {
			await jobs.artifacts.withSharedAccess(async () => {
				const id = buildArtifactId(route[1]), artifact = await jobs.artifacts.read(id);
				if (route.length === 2) response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(artifact));
				else {
					const path = route.slice(2).join('/');
					const output = romBuildFiles(artifact).find(output => output.file === path);
					if (output === undefined) throw new BuildRequestError(404, 'Artifact file not found');
					const file = join(jobs.artifacts.directory(id), output.file), metadata = await stat(file);
					response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': metadata.size,
						'Cache-Control': 'private, max-age=31536000, immutable', ETag: `"${output.digest}"` });
					const completion = finished(response);
					createReadStream(file).on('error', error => response.destroy(error)).pipe(response);
					await completion;
				}
			});
			return;
		} else throw new BuildRequestError(404, 'Build route not found');
		response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(result));
	} catch (error) {
		if (response.headersSent) { response.destroy(error as Error); return; }
		const status = error instanceof BuildRequestError ? error.status : error instanceof SyntaxError ? 400 : (error as NodeJS.ErrnoException).code === 'ENOENT' ? 404 : 500;
		response.writeHead(status, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end(error instanceof Error ? error.message : String(error));
	}
}
