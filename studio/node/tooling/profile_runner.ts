import type { RomToolingMedia } from 'cartlib/tools/media';
import type { HeadlessOptions } from 'bmsx-hosts/node/headless/options';
import { bootHeadlessMachine, createHeadlessFrames, createHeadlessMachine, playHeadless, playHeadlessTimeline, type HeadlessFrame } from 'bmsx-hosts/node/headless/host';
import { CpuProfilerSession, formatCpuProfilerReport } from './cpu_profiler';
import { loadBlua32ToolingImage } from 'bmsx-sdk/toolchain/ts/rompack/blua32_media';
import { readBlua32BiosImports } from 'bmsx-sdk/toolchain/ts/rompack/blua32_bios_imports';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from 'bmsx-spec/bmsx/memory_map';
import { runHostFrame } from 'bmsx-hosts/common/host_frame';
import { serviceNextGxBackendRequest, syncAfterRuntimeUpdate, type HostUpdate } from 'bmsx-hosts/common/machine_step';
import { InstructionStepResult } from 'bmsx-machine/machine/runtime/frame/state';

/** Runs the host frame one instruction at a time and counts each one. */
function profileHostUpdate(profile: CpuProfilerSession): HostUpdate {
	return (session, runtime, presenter, audioOutput, screen, hostDeltaMs) => {
		const cpu = runtime.machine.cpu;
		let previousTickSequence = runtime.frameScheduler.lastTickSequence;
		let stepDeltaMs = session.execution.consumeElapsedTime(hostDeltaMs);
		while (true) {
			// The word the step issues: the running frame stands in front of it.
			const top = cpu.getFrameDepth() - 1;
			const domain = top < 0 ? 0 : cpu.readFrameExecutionDomain(top), pc = top < 0 ? 0 : cpu.readFramePc(top);
			const result = runtime.frameScheduler.stepInstruction(stepDeltaMs);
			stepDeltaMs = 0;
			if (result === InstructionStepResult.Executed) {
				profile.recordInstruction(domain, pc);
				continue;
			}
			if (result === InstructionStepResult.Advanced) continue;
			if (!runtime.machine.gxGpu.backendServicePending()) break;
			previousTickSequence = screen.latchBeforeService(presenter, runtime, previousTickSequence);
			serviceNextGxBackendRequest(runtime, presenter.backend);
		}
		syncAfterRuntimeUpdate(session, runtime, audioOutput, screen, previousTickSequence);
	};
}

export async function runCpuProfile(media: RomToolingMedia, options: HeadlessOptions): Promise<void> {
	const { clock, frames } = createHeadlessFrames(options.mode, options.frameIntervalMs, false);
	const machine = createHeadlessMachine(media.system.bytes, media.cartridge!.bytes, clock, true);
	const profile = new CpuProfilerSession({
		system: loadBlua32ToolingImage(media.system, SYSTEM_ROM_BASE, media.system.index.symbols),
		cartridge: media.cartridge === null ? null : loadBlua32ToolingImage(media.cartridge, CART_ROM_BASE, media.cartridge.index.symbols,
			readBlua32BiosImports(media.system.bytes).base),
	});
	bootHeadlessMachine(machine);
	const update = profileHostUpdate(profile);
	const frame: HeadlessFrame = currentTime => runHostFrame(machine.frameSession, machine.runtime, machine.presenter, machine.input,
		machine.audioOutput, machine.systemOutput, machine.logOutput, machine.presentation, machine.hostOverlayMenu, update, currentTime);
	try {
		if (options.mode.kind === 'timeline') await playHeadlessTimeline(machine, clock, frames, options, options.mode.path, frame);
		else await playHeadless(machine, clock, frames, options.ttlMs, frame);
	} finally {
		console.log('[tooling] Fantasy CPU profiler report:');
		console.log(formatCpuProfilerReport(profile.snapshot(), { topPaths: 60, topFunctions: 60 }));
	}
}
