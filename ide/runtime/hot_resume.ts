import { retireRuntimeFrameScopes } from './frame_scopes';
import type { SuspendedGuestSession } from './suspended_guest';
import type { Input } from '../../hosts/common/input/manager';
import type { Blua32ExecutionBoot } from '../../machine/ts/machine/execution_address_space';
import type { Runtime } from '../../machine/ts/machine/runtime/runtime';
import {
	buildBlua32ExecutionRevision,
} from '../../toolchain/ts/rompack/blua32_revision';
import { clearFaultSnapshot, hasActiveRuntimeFault } from './fault_state';
import {
	compileBlua32Media,
	installBlua32Media,
	layoutBlua32MediaInstallation,
	linkBlua32Media,
	type Blua32MediaInstallation,
	type Blua32BuildRequest,
	type CompiledBlua32Media,
	type RuntimeRomAssetEditBatch,
} from './lua_pipeline';
import {
	CART_EXECUTION_DOMAIN_ID,
	SYSTEM_EXECUTION_DOMAIN_ID,
	executionDomainBit,
	type ExecutionDomainId,
	type ExecutionDomainMask,
} from '../../machine/ts/spec/blua32/execution_domain';
import {
	IO_SYS_STATUS,
	SYS_STATUS_SUPERVISOR_ACTIVE,
	SYS_STATUS_SUPERVISOR_RESUMABLE,
	IO_SYS_SUPERVISOR_FAULT_SEQUENCE,
} from '../../machine/ts/spec/bmsx/io';
import type { RuntimeSourceState } from './sources';
import type { Blua32SourceMedia } from './sources';
import {
	applyRuntimeDebuggerHotResume,
	discardRuntimeDebuggerFramesFrom,
	pushRuntimeDebuggerControlPlan,
	type RuntimeDebuggerState,
} from './debugger_state';
import {
	RuntimeDebuggerPlanResult,
	type RuntimeDebuggerControlPlan,
	type RuntimeDebuggerExecutionContext,
} from './debugger_plans';
import { RuntimeGuestCallPlan } from './guest_call';
import type { RuntimeFaultState } from './fault_state';
import {
	applyHotResumeRelocation,
	type HotResumeRelocation,
	buildHotResumeRelocation,
	type HotResumeRevision,
	type HotResumeRevisions,
} from './hot_resume_relocation';
import type { RuntimeTaskQueue } from '../../hosts/common/runtime_task_queue';
import { blua32ToolingImageForDomain } from '../../toolchain/ts/rompack/blua32_media';
import type { Blua32ImageBase } from '../../toolchain/ts/rompack/blua32_image';
import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';

/** A compiled revision; it links when it is installed, against the machine as it is then. */
export type BuiltBlua32Revision = {
	sourceEditDomains: ExecutionDomainMask;
	compiled: CompiledBlua32Media;
};

export type LinkedBlua32Revision = {
	mediaInstallation: Blua32MediaInstallation;
	revisions: HotResumeRevisions;
};

/** Runtime evidence, distinct from source preparation and command presentation. */
export type HotResumeEvent =
	| { readonly kind: 'applied' | 'initializing' | 'completed' | 'discarded' }
	| { readonly kind: 'rejected' | 'failed'; readonly error: unknown }
	| { readonly kind: 'faulted'; readonly sequence: number };

export type HotResumeAdmission = 'applied' | 'deferred' | 'rejected';

type PreparedHotResume = {
	readonly linked: LinkedBlua32Revision | null;
	readonly media: Blua32SourceMedia;
	readonly initCalls: readonly PreparedHotResumeInitCall[];
	readonly failedCompletionFrameIndex: number;
};

type PreparedHotResumeInitCall = {
	readonly executionDomain: ExecutionDomainId;
	readonly functionAddress: number;
};

const enum HotResumeSupervisorPlanPhase {
	AwaitingSupervisorReady,
	SamplingSupervisorRequestLineLow,
	RaisingSupervisorRequest,
	RunningToUserContinuation,
	ReachedUserContinuation,
}

class HotResumeSupervisorPlan implements RuntimeDebuggerControlPlan {
	public readonly honorUserStops = false;
	private phase: HotResumeSupervisorPlanPhase;

	public constructor(
		private readonly input: Input,
		private readonly runtime: Runtime,
		private readonly runtimeTasks: RuntimeTaskQueue,
		private readonly targetFrameDepth: number,
		private readonly targetExecutionDomain: ExecutionDomainId,
		private readonly targetPc: number,
		supervisorActive: boolean,
		private readonly installation: () => void,
		private readonly isCurrent: () => boolean,
		private readonly report: (event: HotResumeEvent) => void,
	) {
		this.phase = supervisorActive
			? HotResumeSupervisorPlanPhase.AwaitingSupervisorReady
			: HotResumeSupervisorPlanPhase.RunningToUserContinuation;
	}

	public get executionDomainMask(): ExecutionDomainMask {
		return this.phase === HotResumeSupervisorPlanPhase.ReachedUserContinuation
			? 0
			: executionDomainBit(this.targetExecutionDomain);
	}

	public get preMaskableInterruptDomainMask(): ExecutionDomainMask {
		return this.executionDomainMask;
	}

	public shouldStop(executionDomainId: ExecutionDomainId, pc: number): boolean {
		if (this.phase !== HotResumeSupervisorPlanPhase.ReachedUserContinuation
			&& this.runtime.machine.cpu.isUserMode()
			&& this.runtime.machine.cpu.getFrameDepth() === this.targetFrameDepth
			&& executionDomainId === this.targetExecutionDomain
			&& pc === this.targetPc) {
			this.phase = HotResumeSupervisorPlanPhase.ReachedUserContinuation;
			return true;
		}
		return false;
	}

	public willExecute(): void {
		if (this.phase === HotResumeSupervisorPlanPhase.RaisingSupervisorRequest) {
			this.input.setProgrammaticSupervisorRequestLine(true);
			this.phase = HotResumeSupervisorPlanPhase.RunningToUserContinuation;
			return;
		}
		if (this.phase !== HotResumeSupervisorPlanPhase.AwaitingSupervisorReady) {
			return;
		}
		const status = this.runtime.machine.memory.readMappedU32LE(IO_SYS_STATUS);
		if ((status & SYS_STATUS_SUPERVISOR_RESUMABLE) !== 0
			&& !this.input.supervisorRequestLineHigh()) {
			this.phase = HotResumeSupervisorPlanPhase.SamplingSupervisorRequestLineLow;
		}
	}

	public didExecute(): RuntimeDebuggerPlanResult {
		if (this.phase === HotResumeSupervisorPlanPhase.SamplingSupervisorRequestLineLow) {
			this.phase = HotResumeSupervisorPlanPhase.RaisingSupervisorRequest;
			return RuntimeDebuggerPlanResult.Active;
		}
		if (this.phase !== HotResumeSupervisorPlanPhase.ReachedUserContinuation) {
			return RuntimeDebuggerPlanResult.Active;
		}
		this.input.setProgrammaticSupervisorRequestLine(false);
		this.runtimeTasks.schedule(() => {
			// Reset/shutdown may retire the request after the plan queues this write.
			if (this.isCurrent()) this.installation();
		}, error => this.report({ kind: 'failed', error }));
		return RuntimeDebuggerPlanResult.Complete;
	}

	public didFault(): RuntimeDebuggerPlanResult {
		this.input.setProgrammaticSupervisorRequestLine(false);
		this.report({ kind: 'faulted', sequence: this.runtime.machine.memory.readMappedU32LE(IO_SYS_SUPERVISOR_FAULT_SEQUENCE) });
		return RuntimeDebuggerPlanResult.Complete;
	}

	public discard(): void {
		this.input.setProgrammaticSupervisorRequestLine(false);
		this.report({ kind: 'discarded' });
	}
}

export function buildBlua32Revision(
	sources: RuntimeSourceState,
	request: Blua32BuildRequest,
	assetEdits?: RuntimeRomAssetEditBatch,
): BuiltBlua32Revision {
	return {
		// Linker closure can rebuild an unchanged cart after a BIOS edit. Only
		// the explicitly edited source domains request another init call.
		sourceEditDomains: (request.system === 'workspace' ? executionDomainBit(SYSTEM_EXECUTION_DOMAIN_ID) : 0)
			| (request.cartridge === 'workspace' ? executionDomainBit(CART_EXECUTION_DOMAIN_ID) : 0),
		compiled: compileBlua32Media(sources, request, 'live', assetEdits),
	};
}

/**
 * The running machine as a link base: its Strings and bank names. A String
 * the base hands out keeps its text for later decodes of the image.
 */
function liveImageBase(cpu: CPU): Blua32ImageBase {
	const pool = cpu.stringPool, texts = new Map<number, string>();
	return {
		globalNames: cpu.globalNames(false).map(id => pool.bytes(id)),
		systemGlobalNames: cpu.globalNames(true).map(id => pool.bytes(id)),
		findString: value => {
			const id = pool.find(value);
			if (id !== undefined) texts.set(id, value);
			return id;
		},
		stringAt: id => {
			const value = texts.get(id);
			if (value === undefined) throw new Error(`BLua32 String ${id.toString(16)} was not linked from the running machine.`);
			return value;
		},
	};
}

// A BIOS image names no cart String: a text only the cart ROM holds cannot
// get a BIOS record without two identities for one text.
function liveSystemImageBase(live: Blua32ImageBase): Blua32ImageBase {
	return {
		...live,
		findString: value => {
			const id = live.findString(value);
			if (id !== undefined && id >= CART_ROM_BASE) {
				throw new Error(`Hot Resume cannot give the BIOS the String '${value}': only the cartridge ROM holds it. Rebuild and boot the ROM.`);
			}
			return id;
		},
	};
}

/** What a revision of each image links against: the running machine. */
export function liveLinkBases(cpu: CPU): { system: Blua32ImageBase; cartridge: Blua32ImageBase } {
	const live = liveImageBase(cpu);
	return { system: liveSystemImageBase(live), cartridge: live };
}

/** Link a compiled revision against the running machine. Nothing runs between this link and its installation. */
export function linkBlua32Revision(
	sources: RuntimeSourceState,
	runtime: Runtime,
	built: BuiltBlua32Revision,
): LinkedBlua32Revision {
	const rebuilt = linkBlua32Media(
		sources,
		runtime.machine.memory.ramByteCount(),
		built.compiled,
		liveLinkBases(runtime.machine.cpu),
	);
	const revisions: [
		HotResumeRevision | null,
		HotResumeRevision | null,
	] = [null, null];
	if (rebuilt.system !== null) {
		revisions[0] = {
			previousImage: rebuilt.system.previousImage,
			nextImage: rebuilt.system.linked.layout,
			revision: buildBlua32ExecutionRevision(
				rebuilt.system.previousImage,
				rebuilt.system.previousSymbols,
				sources.systemInstalledBlua32Sources,
				rebuilt.system.linked,
				rebuilt.system.sources,
				rebuilt.system.sourceCorrespondence,
			),
		};
	}
	const image = rebuilt.cartridge;
	if (image !== null) {
		const cartridge = sources.cartridge!;
		revisions[1] = {
			previousImage: image.previousImage,
			nextImage: image.linked.layout,
			revision: buildBlua32ExecutionRevision(
				image.previousImage,
				image.previousSymbols,
				cartridge.installedBlua32Sources,
				image.linked,
				image.sources,
				image.sourceCorrespondence,
			),
		};
	}
	return { mediaInstallation: layoutBlua32MediaInstallation(sources, rebuilt), revisions };
}

export function installBlua32Revision(
	sources: RuntimeSourceState,
	runtime: Runtime,
	guest: SuspendedGuestSession,
	built: LinkedBlua32Revision,
	relocation: HotResumeRelocation,
): void {
	const rebuilt = built.mediaInstallation.rebuilt;
	const cpu = runtime.machine.cpu;
	const executionAddressSpace = runtime.machine.executionAddressSpace;
	retireRuntimeFrameScopes(runtime, sources, guest);
	installBlua32Media(sources, runtime, built.mediaInstallation);
	const replacements: Blua32ExecutionBoot[] = [];
	if (rebuilt.system !== null) replacements.push(executionAddressSpace.resolveSystemDomain());
	if (rebuilt.cartridge !== null && cpu.isExecutionDomainResident(CART_EXECUTION_DOMAIN_ID)) {
		const image = executionAddressSpace.resolveDomain(CART_EXECUTION_DOMAIN_ID);
		if (!image) {
			throw new Error('Active execution domain has no BLua32 executable image.');
		}
		replacements.push(image);
	}
	cpu.replaceExecutionImages(replacements);
	applyHotResumeRelocation(cpu, relocation);
}

/** Admit installation or a supervisor-return plan; init completion is reported by its physical roots. */
export function admitHotResume(
	sources: RuntimeSourceState,
	guest: SuspendedGuestSession,
	fault: RuntimeFaultState,
	debuggerState: RuntimeDebuggerState,
	input: Input,
	runtimeTasks: RuntimeTaskQueue,
	runtime: Runtime,
	built: BuiltBlua32Revision | null,
	isCurrent: () => boolean,
	report: (event: HotResumeEvent) => void,
	context: RuntimeDebuggerExecutionContext = 'game',
): HotResumeAdmission {
	runtime.machine.cpu.requirePublishedState();
	if (!runtime.admitVideoBoundaryMutation(hasActiveRuntimeFault(fault, runtime) || debuggerState.source.stop !== undefined || debuggerState.plans.controlSuspended)) {
		report({ kind: 'rejected', error: new Error('Finish the active CPU/device frontier before installing an image revision.') });
		return 'rejected';
	}
	const sourceEditDomains = built === null ? 0 : built.sourceEditDomains;
	const rebuildSystem = (sourceEditDomains & executionDomainBit(SYSTEM_EXECUTION_DOMAIN_ID)) !== 0;
	const rebuildCartridge = (sourceEditDomains & executionDomainBit(CART_EXECUTION_DOMAIN_ID)) !== 0;
	const rebuildMedia = built !== null;
	const cpu = runtime.machine.cpu;
	const activeDomain = cpu.activeExecutionDomain();
	let stageCartridgeInit = !rebuildMedia || activeDomain === CART_EXECUTION_DOMAIN_ID && rebuildCartridge;
	let cartridgeInitExecutionDomain = activeDomain;
	let stageSystemInit = rebuildSystem;
	const supervisorActive = (
		runtime.machine.memory.readMappedU32LE(IO_SYS_STATUS)
		& SYS_STATUS_SUPERVISOR_ACTIVE
	) !== 0;
	const deferUntilUserExecution = supervisorActive || !cpu.isUserMode();
	debuggerState.plans.pruneCompletedCompletionBatches();
	let userFrameDepth = cpu.getFrameDepth();
	let failedCompletionFrameIndex = -1;
	if (deferUntilUserExecution) {
		userFrameDepth = cpu.readExceptionReturnFrameDepth();
		if (supervisorActive) {
			const exceptionFunctionAddress = sources.systemRom.header.blua32ExceptionFunctionAddress;
			let supervisorExceptionFrameIndex = cpu.getFrameDepth() - 1;
			while (!cpu.isExceptionFrame(supervisorExceptionFrameIndex)
				|| cpu.readFrameFunctionAddress(supervisorExceptionFrameIndex)
					!== exceptionFunctionAddress) {
				supervisorExceptionFrameIndex -= 1;
			}
			if (!cpu.isNonMaskableExceptionFrame(supervisorExceptionFrameIndex)) {
				let completionFrameIndex = supervisorExceptionFrameIndex - 1;
				while (completionFrameIndex >= 0
					&& !cpu.readFrameReturnsToCompletionLatch(completionFrameIndex)) {
					completionFrameIndex -= 1;
				}
				const failedBatch = debuggerState.plans.completionBatchAtFrame(
					cpu.activeThread.address,
					completionFrameIndex,
				);
				if (failedBatch === null) {
					failedCompletionFrameIndex = completionFrameIndex;
				} else {
					failedCompletionFrameIndex = failedBatch.firstFrameIndex;
					const uncompletedCallCount = completionFrameIndex
						- failedBatch.firstFrameIndex
						+ 1;
					for (let callIndex = 0; callIndex < uncompletedCallCount; callIndex += 1) {
						const domain = failedBatch.executionDomains[callIndex];
						if (domain === SYSTEM_EXECUTION_DOMAIN_ID) {
							stageSystemInit = true;
						} else {
							stageCartridgeInit = true;
							cartridgeInitExecutionDomain = domain;
						}
					}
				}
			}
		}
	}
	const installation = (): HotResumeAdmission => {
		cpu.requirePublishedState();
		if (deferUntilUserExecution && !runtime.admitExternalCpuMutation()) {
			report({ kind: 'rejected', error: new Error('Finish the active CPU/device frontier before installing an image revision.') });
			return 'rejected';
		}
		const retainedFrameCount = failedCompletionFrameIndex >= 0
			? failedCompletionFrameIndex
			: cpu.getFrameDepth();
		let linked: LinkedBlua32Revision | null;
		let relocation: HotResumeRelocation | null;
		try {
			linked = built === null ? null : linkBlua32Revision(sources, runtime, built);
			relocation = linked === null
				? null
				: buildHotResumeRelocation(cpu, linked.revisions, retainedFrameCount);
		} catch (error) {
			// Unlinkable and unsupported live edits reject before any media/CPU
			// write. They must not fault the mutation queue or stop the program.
			report({ kind: 'rejected', error });
			return 'rejected';
		}
		const media = linked === null ? sources.currentBlua32Media : linked.mediaInstallation.sourceMedia;
		const initCalls: PreparedHotResumeInitCall[] = [];
		if (stageCartridgeInit) {
			const address = blua32ToolingImageForDomain(media, cartridgeInitExecutionDomain)!.layout.header.initFunctionAddress;
			if (address !== 0) initCalls.push({ executionDomain: cartridgeInitExecutionDomain, functionAddress: address });
		}
		if (stageSystemInit) {
			const address = media.system!.layout.header.initFunctionAddress;
			if (address !== 0) initCalls.push({ executionDomain: SYSTEM_EXECUTION_DOMAIN_ID, functionAddress: address });
		}
		const prepared: PreparedHotResume = { linked, media, initCalls, failedCompletionFrameIndex };
		applyPreparedHotResume(
			sources,
			guest,
			fault,
			debuggerState,
			runtime,
			prepared,
			relocation,
			report,
			context,
		);
		report({ kind: prepared.initCalls.length === 0 ? 'completed' : 'initializing' });
		return 'applied';
	};
	if (deferUntilUserExecution) {
		const targetFrameIndex = userFrameDepth - 1;
		// The accepted supervisor-return plan executes against the retained
		// machine, not against recorded historical input.
		runtime.history.stop();
		pushRuntimeDebuggerControlPlan(
			debuggerState,
			new HotResumeSupervisorPlan(
				input,
				runtime,
				runtimeTasks,
				userFrameDepth,
				cpu.readFrameExecutionDomain(targetFrameIndex),
				cpu.readFramePc(targetFrameIndex),
				supervisorActive,
				installation,
				isCurrent,
				report,
			),
			context,
		);
		return 'deferred';
	}
	return installation();
}

function applyPreparedHotResume(
	sources: RuntimeSourceState,
	guest: SuspendedGuestSession,
	fault: RuntimeFaultState,
	debuggerState: RuntimeDebuggerState,
	runtime: Runtime,
	prepared: PreparedHotResume,
	relocation: HotResumeRelocation | null,
	report: (event: HotResumeEvent) => void,
	context: RuntimeDebuggerExecutionContext,
): void {
	const cpu = runtime.machine.cpu;
	// Preparation (including relocation rejection) leaves history untouched.
	// A no-source-change resume still mutates the heap through its init calls.
	if (prepared.linked === null) runtime.history.stop();
	if (prepared.failedCompletionFrameIndex >= 0) {
		retireRuntimeFrameScopes(runtime, sources, guest, cpu.activeThread.address, prepared.failedCompletionFrameIndex);
		cpu.abortCompletionCall(prepared.failedCompletionFrameIndex);
		debuggerState.plans.discardCompletionBatchesFrom(
			cpu.activeThread.address,
			prepared.failedCompletionFrameIndex,
		);
		discardRuntimeDebuggerFramesFrom(
			debuggerState,
			prepared.failedCompletionFrameIndex,
		);
	}
	if (prepared.linked !== null) {
		installBlua32Revision(
			sources,
			runtime,
			guest,
			prepared.linked,
			relocation!,
		);
	}
	report({ kind: 'applied' });
	clearFaultSnapshot(fault);
	fault.hostFrameFailure = undefined;
	applyRuntimeDebuggerHotResume(
		debuggerState,
		debuggerState.breakpoints.compile(prepared.media),
	);
	const firstFrameIndex = cpu.getFrameDepth();
	const stagedExecutionDomains: ExecutionDomainId[] = [];
	for (const call of prepared.initCalls) {
		cpu.beginCompletionCallInExecutionDomain(
			call.executionDomain,
			call.functionAddress,
		);
		stagedExecutionDomains.push(call.executionDomain);
	}
	if (stagedExecutionDomains.length !== 0) {
		debuggerState.plans.pushCompletionBatch(
			cpu.activeThread.address,
			firstFrameIndex,
			stagedExecutionDomains,
			result => report(result.status === 'faulted'
				? { kind: 'faulted', sequence: result.sequence }
				: { kind: result.status }),
		);
		if (context === 'workbench') {
			// The ordinary call fence stops before returning to gameplay, including
			// a pending IRQ. Breakpoints can suspend init without losing its roots.
			pushRuntimeDebuggerControlPlan(debuggerState,
				new RuntimeGuestCallPlan(runtime, firstFrameIndex, 'completion', true, completed => {
					if (completed) debuggerState.plans.pruneCompletedCompletionBatches();
				}), context);
		}
	}
}
