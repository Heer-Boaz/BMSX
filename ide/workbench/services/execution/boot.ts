import { buildAemSourceRevision, installAemPackage, recordAemSourceApplyFailure } from '../../../runtime/aem';
import type { ResourceDomain, RuntimeResource } from '../../../common/resource';
import type { Blua32SourceImage } from '../../../runtime/sources';
import type { Runtime } from '../../../../machine/ts/machine/runtime/runtime';
import type { EditorTextModelService } from '../../../editor/model/model_service';
import type { HostAudioOutput } from '../../../../hosts/common/audio_output';
import { HostPauseReason, type HostExecutionControl } from '../../../../hosts/common/execution_control';
import type { RuntimeTaskQueue } from '../../../../hosts/common/runtime_task_queue';
import type { RuntimeFaultState } from '../../../runtime/fault_state';
import { enterSystemSources, type RuntimeSourceState } from '../../../runtime/sources';
import { blua32MediaRequiresRebuild, bootInstalledBlua32Media, installBlua32Media,
	prepareBlua32MediaBoot, type Blua32CartridgeEntry, type Blua32MediaInstallation } from '../../../runtime/lua_pipeline';
import type { WorkspaceRecord } from '../../../workspace/records';
import { applyAllWorkspaceSourceOverrides, applyLuaTextModelSources } from '../../../workspace/workspace';
import { captureLuaTextModelSources, type LuaTextModelSourceSnapshot } from '../working_copy/lua_sources';

type BootPhase = 'queued' | 'reading-sources' | 'building' | 'installing' | 'resetting';
type BootCancellation = 'interrupted' | 'superseded' | 'machine-reset' | 'shutdown';
type BootEffects = { readonly installed: boolean; readonly reset: boolean };

/** Reset acknowledges physical reset registers, never completion of arbitrary guest initialization. */
export type BootResult = BootEffects & (
	| { readonly status: 'reset' }
	| { readonly status: 'rejected'; readonly error: unknown }
	| { readonly status: 'failed'; readonly phase: BootPhase; readonly error: unknown }
	| { readonly status: 'cancelled'; readonly reason: BootCancellation }
);

export interface BootOperation {
	readonly id: number;
	readonly kind: 'startup' | 'reboot';
	readonly sourceSnapshots: readonly LuaTextModelSourceSnapshot[];
	readonly entry: Blua32CartridgeEntry | undefined;
	readonly status: BootPhase | BootResult['status'];
	readonly result: BootResult | null;
	readonly completion: Promise<BootResult>;
}

class PendingBoot implements BootOperation {
	public phase: BootPhase = 'queued';
	public installed = false;
	public reset = false;
	public result: BootResult | null = null;
	private resolveCompletion!: (result: BootResult) => void;
	public readonly completion = new Promise<BootResult>(resolve => { this.resolveCompletion = resolve; });
	private readonly onAbort = () => this.finish({ status: 'cancelled', reason: 'interrupted', installed: this.installed, reset: this.reset });

	public constructor(
		public readonly id: number,
		public readonly kind: 'startup' | 'reboot',
		public readonly sourceSnapshots: readonly LuaTextModelSourceSnapshot[],
		public readonly entry: Blua32CartridgeEntry | undefined,
		private readonly signal?: AbortSignal,
	) { signal?.addEventListener('abort', this.onAbort, { once: true }); }

	public get status(): BootOperation['status'] { return this.result === null ? this.phase : this.result.status; }

	public finish(result: BootResult): void {
		if (this.result !== null) return;
		this.signal?.removeEventListener('abort', this.onAbort);
		this.result = result;
		this.resolveCompletion(result);
	}

	public readonly fail = (error: unknown): void => {
		this.finish({ status: 'failed', phase: this.phase, installed: this.installed, reset: this.reset, error });
	};
}

/** Owns accepted boot inputs, physical reset and lifetime, not editor views or guest readiness. */
export class BootService {
	private latest: PendingBoot | null = null;
	private serial = 0;
	private closing = false;

	public constructor(
		private readonly models: EditorTextModelService,
		private readonly sources: RuntimeSourceState,
		private readonly fault: RuntimeFaultState,
		private readonly runtime: Runtime,
		private readonly tasks: RuntimeTaskQueue,
		private readonly execution: HostExecutionControl,
		private readonly audioOutput: HostAudioOutput,
		private readonly dirtyRecords: ReadonlyMap<string, WorkspaceRecord>,
	) {
		// Restored panes may query execution before start() can consume recovered sources.
		this.execution.setPauseReason(HostPauseReason.AwaitingLaunch, true);
	}

	public get acceptingRequests(): boolean { return !this.closing; }
	public get latestOperation(): BootOperation | null { return this.latest; }

	/** Composition calls this before the first host frame, after workspace recovery. */
	public start(source: 'workspace' | 'installed' = 'workspace'): BootOperation {
		const operation = this.accept('startup');
		try {
			if (source === 'installed') {
				// Opening a published bundle must not rebuild it from recovered or newer workspace text.
				this.installAndReset(operation, null);
				return operation;
			}
			let prepared: Blua32MediaInstallation | null;
			try {
				prepared = this.prepare(operation);
			} catch (error) {
				// Initialize packed hardware for inspection only. The launch hold stays
				// set: rejected authored source must not silently run the packed program.
				this.reset(operation);
				operation.finish({ status: 'rejected', installed: false, reset: true, error });
				return operation;
			}
			this.installAndReset(operation, prepared);
		} catch (error) {
			operation.fail(error);
		}
		return operation;
	}

	public reboot(entry?: Blua32CartridgeEntry, signal?: AbortSignal): BootOperation {
		signal?.throwIfAborted();
		const operation = this.accept('reboot', entry, signal);
		void this.tasks.schedule(async () => {
			if (operation.result !== null) return;
			operation.phase = 'reading-sources';
			await applyAllWorkspaceSourceOverrides(this.sources.catalog, this.dirtyRecords);
			if (operation.result !== null) return;
			let prepared: Blua32MediaInstallation | null;
			try {
				prepared = this.prepare(operation);
			} catch (error) {
				operation.finish({ status: 'rejected', installed: false, reset: false, error });
				return;
			}
			this.installAndReset(operation, prepared);
		}, operation.fail);
		return operation;
	}

	/** Explicit asset rebuild and reset; no relocation of live code or debugger-injected calls. */
	public rebootWithAudioMap(resource: RuntimeResource, domain: ResourceDomain, image: Blua32SourceImage, rom: Uint8Array, source: string): BootOperation {
		const operation = this.accept('reboot');
		void this.tasks.schedule(() => {
			if (operation.result !== null) return;
			const layer = domain === -1 ? this.sources.systemRom : this.sources.cartridgeSlots[domain]?.rom;
			const current = domain === -1 ? this.sources.currentBlua32Media.system : this.sources.currentBlua32Media.cartridgeSlots[domain];
			if (current !== image || layer?.bytes !== rom || image.sourceContextId !== resource.contextId) {
				operation.finish({ status: 'rejected', installed: false, reset: false, error: new Error('Selected installation changed before reboot.') });
				return;
			}
			operation.phase = 'building';
			let built: ReturnType<typeof buildAemSourceRevision>;
			try {
				if (!layer.index.entries.some(entry => entry.type === 'aem' && entry.resid === resource.source.resid))
					throw new Error('The audio map is not in the installed ROM.');
				built = buildAemSourceRevision(this.sources, this.runtime.machine.memory.ramByteCount(), resource, domain, source);
			} catch (error) {
				recordAemSourceApplyFailure(this.sources, resource, domain);
				operation.finish({ status: 'rejected', installed: false, reset: false, error });
				return;
			}
			this.installAndReset(operation, built.installation, built);
		}, operation.fail);
		return operation;
	}

	private accept(kind: BootOperation['kind'], entry?: Blua32CartridgeEntry, signal?: AbortSignal): PendingBoot {
		if (this.closing) throw new Error('Cannot boot after workbench shutdown has started.');
		this.cancelPending('superseded');
		const operation = new PendingBoot(++this.serial, kind, captureLuaTextModelSources(this.models, this.sources.catalog),
			entry === undefined ? undefined : { ...entry }, signal);
		this.latest = operation;
		return operation;
	}

	private prepare(operation: PendingBoot): Blua32MediaInstallation | null {
		operation.phase = 'building';
		if (operation.entry?.domain === 1) {
			const first = this.sources.cartridgeSlots[0];
			if (first !== null && first.rom.header.blua32ImageOffset !== 0
				&& first.rom.header.blua32StartupFunctionAddress !== 0) {
				throw new Error('CART 1 cannot launch: BIOS boots CART 0 first.');
			}
		}
		applyLuaTextModelSources(this.sources.catalog, operation.sourceSnapshots);
		return prepareBlua32MediaBoot(this.sources, this.runtime,
			blua32MediaRequiresRebuild(this.sources), operation.entry);
	}

	private installAndReset(operation: PendingBoot, prepared: Blua32MediaInstallation | null, audioMap?: ReturnType<typeof buildAemSourceRevision>): void {
		operation.phase = 'installing';
		this.execution.setPauseReason(HostPauseReason.AwaitingLaunch, true);
		if (prepared !== null) {
			installBlua32Media(this.sources, this.runtime, prepared);
			operation.installed = true;
			if (audioMap !== undefined) installAemPackage(this.sources, audioMap);
		}
		this.reset(operation);
		if (operation.kind === 'reboot') {
			this.audioOutput.muteSystem(false);
			this.audioOutput.restart(this.runtime.timing.ufpsScaled);
		}
		this.execution.setPauseReason(HostPauseReason.AwaitingLaunch, false);
		operation.finish({ status: 'reset', installed: operation.installed, reset: true });
	}

	private reset(operation: PendingBoot): void {
		operation.phase = 'resetting';
		enterSystemSources(this.sources);
		bootInstalledBlua32Media(this.fault, this.runtime);
		operation.reset = true;
	}

	public didReplaceMachine(): void {
		// boot() notifies synchronously. Only that operation owns this reset;
		// external reset/restore retires queued work and its command feedback.
		if (this.latest?.status === 'resetting') return;
		this.cancelPending('machine-reset');
		this.execution.setPauseReason(HostPauseReason.AwaitingLaunch, false);
	}

	private cancelPending(reason: BootCancellation): void {
		const operation = this.latest;
		this.latest = null;
		operation?.finish({ status: 'cancelled', installed: operation.installed, reset: operation.reset, reason });
	}

	public failPending(error: unknown): void { this.latest?.fail(error); }

	public shutdown(): Promise<void> {
		this.closing = true;
		this.cancelPending('shutdown');
		return this.tasks.join();
	}
}
