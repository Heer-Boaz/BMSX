import { BuildRequestError } from './errors';
import { randomUUID } from 'node:crypto';
import { fork, type ChildProcess } from 'node:child_process';
import { realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isBuildTerminal, type StudioBuildRequest, type StudioBuildJob, type StudioBuildSnapshot, type StudioBuildChange } from '../../common/studio_builds';
import { RomArtifactStore, type PreparedRomArtifact } from '../../../scripts/rompacker/artifacts';
import type { MediaBuildOptions } from '../../../scripts/rompacker/build';
import type { WorkspaceProjects } from '../workspace/projects';
import { SYSTEM_ROM_NAME } from '../../../toolchain/ts/rompack/system';

const RECENT_JOBS = 50, QUEUE_LIMIT = 8, LOG_BYTES = 256 * 1024;
type WorkerMessage = { type: 'progress'; phase: string } | { type: 'prepared'; result: PreparedRomArtifact } | { type: 'failed'; error: string };
type Running = { id: string; child: ChildProcess; stop?: 'cancelled' | 'interrupted'; publishing: boolean; done: Promise<void> };

/** Build requests and diagnostics live only for this server session. */
export class StudioBuildJobs {
	private readonly jobs = new Map<string, StudioBuildJob>();
	private readonly admitting = new Map<string, { request: StudioBuildRequest; result: Promise<StudioBuildJob> }>();
	private readonly listeners = new Set<(change: StudioBuildChange) => void>();
	private readonly queue: string[] = [];
	private running: Running | undefined;
	private draining: Promise<void> | undefined;
	private closing = false;
	private revision = 0;
	public readonly artifacts: RomArtifactStore;

	private readonly generation = Date.now();
	private readonly logs = new Map<string, Buffer[]>();

	private constructor(public readonly workspace: string, public readonly root: string, public readonly projects: WorkspaceProjects) {
		this.artifacts = new RomArtifactStore(root);
	}

	public static async open(workspace: string, root: string, projects: WorkspaceProjects): Promise<StudioBuildJobs> {
		const jobs = new StudioBuildJobs(await realpath(workspace), root, projects);
		await jobs.artifacts.prune();
		return jobs;
	}

	public snapshot(): StudioBuildSnapshot { return { generation: this.generation, revision: this.revision, jobs: [...this.jobs.values()] }; }
	public subscribe(listener: (change: StudioBuildChange) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }

	public get(id: string): StudioBuildJob | undefined { return this.jobs.get(id); }
	public log(id: string): string {
		const chunks = this.logs.get(id);
		if (!chunks) throw new BuildRequestError(404, 'Build not found');
		return Buffer.concat(chunks).toString('utf8');
	}

	public async admit(request: StudioBuildRequest): Promise<StudioBuildJob> {
		const pending = this.admitting.get(request.requestId);
		const previous = pending === undefined ? this.get(request.requestId) : undefined;
		const accepted = pending?.request ?? previous?.request;
		if (accepted !== undefined) {
			if (accepted.target !== request.target || accepted.debug !== request.debug || accepted.optLevel !== request.optLevel) {
				throw new BuildRequestError(409, 'Request ID already names a different build');
			}
			return pending === undefined ? previous! : pending.result;
		}
		const result = this.accept(request);
		this.admitting.set(request.requestId, { request, result });
		try { return await result; } finally { this.admitting.delete(request.requestId); }
	}

	private async accept(request: StudioBuildRequest): Promise<StudioBuildJob> {
		if (this.closing) throw new BuildRequestError(503, 'Build service is shutting down');
		if (!(await this.projects.targets()).includes(request.target)) throw new BuildRequestError(404, 'Unknown cartridge target');
		const project = await this.projects.resolveCartridge(request.target);
		// Admission is synchronous from here: concurrent discovery cannot overfill the queue
		// or admit new work after close() has stopped admission.
		if (this.closing) throw new BuildRequestError(503, 'Build service is shutting down');
		if (this.queue.length >= QUEUE_LIMIT) throw new BuildRequestError(429, 'Build queue is full');
		this.logs.set(request.requestId, []);
		const job = this.changed({ request, project, state: 'queued', artifactAvailable: false, phase: 'Waiting to capture saved inputs', acceptedAt: Date.now(), updatedAt: Date.now() });
		this.queue.push(request.requestId); this.pump();
		return job;
	}

	public async cancel(id: string): Promise<StudioBuildJob> {
		const admission = this.admitting.get(id);
		if (admission !== undefined) await admission.result;
		const job = this.get(id);
		if (job === undefined) throw new BuildRequestError(404, 'Unknown build request ID');
		if (isBuildTerminal(job.state)) return job;
		if (this.running?.id === id) {
			if (!this.running.publishing) { this.running.stop = 'cancelled'; this.running.child.kill('SIGKILL'); }
			await this.running.done; // Cancellation acknowledges termination, not merely a signal.
		} else {
			this.queue.splice(this.queue.indexOf(id), 1);
			this.transition(job, { state: 'cancelled', phase: 'Cancelled before input capture' });
		}
		return this.get(id)!;
	}

	private pump(): void {
		if (this.draining !== undefined) return;
		this.draining = this.drain().catch(error => { this.closing = true; console.error('Build failed:', error); }).finally(() => { this.draining = undefined; if (this.queue.length !== 0 && !this.closing) this.pump(); });
	}

	private async drain(): Promise<void> {
		await this.artifacts.withSharedAccess(async () => {
			while (this.queue.length !== 0 && !this.closing) {
				const id = this.queue.shift()!;
				const job = this.jobs.get(id)!;
				const child = fork(fileURLToPath(new URL('../../../scripts/rompacker/worker.ts', import.meta.url)), [], {
					cwd: this.workspace, execArgv: ['--import', createRequire(import.meta.url).resolve('tsx')], stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
				});
				const running: Running = { id, child, publishing: false, done: undefined };
				this.running = running;
				running.done = this.execute(job, running);
				await running.done;
				this.running = undefined;
			}
		});
		const current = await this.artifacts.prune();
		for (const job of this.jobs.values()) {
			if (job.state !== 'completed') continue;
			const artifactAvailable = current.has(job.artifact!);
			if (job.artifactAvailable !== artifactAvailable) this.transition(job, { artifactAvailable });
		}
	}

	private async execute(job: StudioBuildJob, running: Running): Promise<void> {
		const stage = this.artifacts.staging(randomUUID());
		const log = this.logs.get(job.request.requestId)!;
		let logged = 0, result: PreparedRomArtifact | undefined, failure: string | undefined, progressTimer: ReturnType<typeof setTimeout> | undefined, phase = '';
		const output = (bytes: Buffer) => {
			if (logged >= LOG_BYTES) return;
			const chunk = bytes.subarray(0, LOG_BYTES - logged);
			log.push(chunk); logged += chunk.length;
			if (logged === LOG_BYTES) log.push(Buffer.from('\n[Build log truncated at 256 KiB]\n'));
		};
		running.child.stdout!.on('data', output); running.child.stderr!.on('data', output);
		const flushProgress = () => { progressTimer = undefined; this.changed({ ...this.jobs.get(job.request.requestId)!, phase, updatedAt: Date.now() }); };
		running.child.on('message', (message: WorkerMessage) => {
			if (message.type === 'prepared') result = message.result;
			else if (message.type === 'failed') failure = message.error;
			else { phase = message.phase; if (progressTimer === undefined) progressTimer = setTimeout(flushProgress, 100); }
		});
		const exited = new Promise<void>(resolve => {
			running.child.once('error', error => { failure = String(error); });
			running.child.once('close', () => resolve());
		});
		try {
			job = this.transition(job, { state: 'running', phase: 'Capture inputs' });
			const options: MediaBuildOptions = { domain: 'cart', target: job.project.target,
				respath: join(job.project.cartridge.projectRoot, 'res'),
				systemRom: join(this.workspace, 'dist', 'system', `${SYSTEM_ROM_NAME}${job.request.debug ? '.debug' : ''}.rom`),
				debug: job.request.debug, optLevel: job.request.optLevel, force: false, inputAccess: { kind: 'rooted', root: this.workspace } };
			running.child.send({ options, root: this.root, stage });
			await exited;
			clearTimeout(progressTimer);
			if (running.stop !== undefined) { this.transition(job, { state: running.stop, phase: 'Producer stopped' }); return; }
			if (failure !== undefined || result === undefined) throw new Error(failure ?? 'Build worker exited without a result');
			running.publishing = true;
			job = this.transition(job, { state: 'publishing', phase: 'Publish complete artifact', artifact: result.artifact.id });
			// No await between cancellation arbitration and entering publication; publication wins from here.
			await this.artifacts.publishBuild(stage, result);
			this.transition(job, { state: 'completed', artifactAvailable: true, phase: result.reused ? 'Unchanged artifact available' : 'New artifact available' });
		} catch (error) {
			running.child.kill('SIGKILL'); await exited;
			this.transition(job, { state: running.stop ?? 'failed', phase: 'Producer stopped', error: error instanceof Error ? error.message : String(error) });
		} finally {
			clearTimeout(progressTimer);
			await rm(stage, { recursive: true, force: true });
		}
	}

	private changed(value: Omit<StudioBuildJob, 'version'>): StudioBuildJob {
		const job: StudioBuildJob = { ...value, version: { generation: this.generation, sequence: this.revision + 1 } };
		this.jobs.set(job.request.requestId, job);
		if (this.jobs.size > RECENT_JOBS) {
			const oldest = [...this.jobs.values()].filter(job => isBuildTerminal(job.state)).sort((a, b) => a.acceptedAt - b.acceptedAt)[0];
			if (oldest !== undefined) { this.jobs.delete(oldest.request.requestId); this.logs.delete(oldest.request.requestId); }
		}
		const change = { revision: ++this.revision, job };
		for (const listener of this.listeners) listener(change);
		return job;
	}
	private transition(job: StudioBuildJob, update: Partial<StudioBuildJob>): StudioBuildJob {
		return this.changed({ ...job, ...update, updatedAt: Date.now() });
	}
	public async close(): Promise<void> {
		this.closing = true;
		await Promise.allSettled([...this.admitting.values()].map(admission => admission.result));
		for (const id of this.queue.splice(0)) this.transition(this.jobs.get(id)!, { state: 'interrupted', phase: 'Server stopped before input capture' });
		if (this.running !== undefined && !this.running.publishing) {
			this.running.stop = 'interrupted'; this.running.child.kill('SIGKILL');
		}
		await this.draining;
	}
}
