import { BuildRequestError } from './errors';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { isBuildTerminal, type StudioBuildRequest, type StudioBuildJob, type StudioBuildSnapshot, type StudioBuildChange } from '../../common/studio_builds';
import { romCompanion, romFileName } from 'bmsx/toolchain/ts/rompack/build_manifest';
import type { WorkspaceProjects } from '../workspace/projects';
import { SYSTEM_ROM_NAME } from 'bmsx/toolchain/ts/rompack/system';

const RECENT_JOBS = 50, QUEUE_LIMIT = 8, LOG_BYTES = 256 * 1024;
type Running = { id: string; child: ChildProcess; stop?: 'cancelled' | 'interrupted'; done: Promise<void> };

/** Build requests and diagnostics live only for this server session. */
export class StudioBuildJobs {
	private readonly jobs = new Map<string, StudioBuildJob>();
	private readonly admitting = new Map<string, { request: StudioBuildRequest; result: Promise<StudioBuildJob> }>();
	private readonly listeners = new Set<(change: StudioBuildChange) => void>();
	private readonly queue: string[] = [];
	private running: Running | undefined;
	private closing = false;
	private revision = 0;

	private readonly generation = Date.now();
	private readonly logs = new Map<string, Buffer[]>();

	public constructor(public readonly projects: WorkspaceProjects, public readonly outputDirectory: string) {}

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
		const job = this.changed({ request, project, state: 'queued', phase: 'Waiting to build', acceptedAt: Date.now(), updatedAt: Date.now() });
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
			await this.stop(this.running, 'cancelled');
		} else {
			this.queue.splice(this.queue.indexOf(id), 1);
			this.transition(job, { state: 'cancelled', phase: 'Cancelled before build' });
		}
		return this.get(id)!;
	}

	// npm runs the script through a shell. Stopping only npm leaves the compiler writing to dist/.
	private async stop(running: Running, reason: 'cancelled' | 'interrupted'): Promise<void> {
		const { pid, exitCode, signalCode } = running.child;
		if (running.stop === undefined && pid !== undefined && exitCode === null && signalCode === null) {
			running.stop = reason;
			if (process.platform === 'win32') {
				await promisify(execFile)('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
			} else {
				try { process.kill(-pid, 'SIGKILL'); }
				catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
			}
		}
		await running.done;
	}

	private pump(): void {
		if (this.running || this.closing || !this.queue.length) return;
		const id = this.queue.shift()!;
		const job = this.jobs.get(id)!;
		const project = job.project.cartridge.projectRoot;
		const args = project.length === 0 ? ['run', 'build', '--'] : ['run', 'build:cart', '--', project];
		if (job.request.debug) args.push('--debug');
		args.push(`-O${job.request.optLevel}`);
		const windows = process.platform === 'win32';
		const child = spawn(windows ? 'cmd.exe' : 'npm', windows ? ['/d', '/c', 'npm', ...args] : args,
			{ cwd: this.projects.root, env: { ...process.env, ROM_OUTPUT_DIR: this.outputDirectory },
				stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !windows });
		const running: Running = { id, child, done: undefined };
		this.running = running;
		running.done = this.execute(job, running).finally(() => { this.running = undefined; this.pump(); });
		this.transition(job, { state: 'running', phase: `npm ${args.join(' ')}` });
	}

	private async execute(job: StudioBuildJob, running: Running): Promise<void> {
		const log = this.logs.get(running.id)!;
		let logged = 0;
		const output = (bytes: Buffer) => {
			if (logged >= LOG_BYTES) return;
			const chunk = bytes.subarray(0, LOG_BYTES - logged);
			log.push(chunk); logged += chunk.length;
			if (logged === LOG_BYTES) log.push(Buffer.from('\n[Build log truncated at 256 KiB]\n'));
		};
		const child = running.child;
		child.stdout!.on('data', output);
		child.stderr!.on('data', output);
		try {
			const status = await new Promise<number | string>((resolve, reject) => {
				child.once('error', reject);
				child.once('close', (code, signal) => resolve(code ?? signal!));
			});
			if (running.stop) { this.transition(job, { state: running.stop, phase: 'Build stopped' }); return; }
			if (status !== 0) throw new Error(`npm exited with ${status}. See the build log.`);
			const { target, debug } = job.request;
			const cartridge = romFileName(target, debug), system = `system/${romFileName(SYSTEM_ROM_NAME, debug)}`;
			for (const file of [cartridge, system]) {
				await access(join(this.outputDirectory, file));
				await access(join(this.outputDirectory, romCompanion(file), 'index.bin'));
			}
			for (const previous of this.jobs.values()) {
				if (previous.output?.cartridge === cartridge) this.transition(previous, { output: undefined, phase: 'Replaced by a newer build' });
			}
			this.transition(job, { state: 'completed', phase: `Built ${cartridge}`, output: { cartridge, system } });
		} catch (error) {
			this.transition(job, { state: 'failed', phase: 'Build failed', error: error instanceof Error ? error.message : String(error) });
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
		for (const id of this.queue.splice(0)) this.transition(this.jobs.get(id)!, { state: 'interrupted', phase: 'Server stopped before build' });
		if (this.running) await this.stop(this.running, 'interrupted');
	}
}
