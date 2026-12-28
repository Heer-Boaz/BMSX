import type { RomToolingMedia } from 'cartlib/tools/media';
import type { HeadlessOptions } from 'bmsx-hosts/node/headless/options';
import { bootHeadlessMachine, createHeadlessFrames, createHeadlessMachine, playHeadless, playHeadlessTimeline, type HeadlessFrame } from 'bmsx-hosts/node/headless/host';
import { CpuProfilerSession, formatCpuProfilerReport } from './cpu_profiler';
import { loadBlua32ToolingImage } from 'bmsx-sdk/toolchain/ts/rompack/blua32_media';
import { readBlua32BiosImports } from 'bmsx-sdk/toolchain/ts/rompack/blua32_bios_imports';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from 'bmsx-spec/bmsx/memory_map';
import { runCpuProfileHostFrame } from './cpu_profile_frame';

export async function runCpuProfile(media: RomToolingMedia, options: HeadlessOptions): Promise<void> {
	const { clock, frames } = createHeadlessFrames(options.mode, options.frameIntervalMs, false);
	const machine = createHeadlessMachine(media.system.bytes, media.cartridge!.bytes, clock, true);
	machine.hostOverlayMenu.bindMenuShortcuts();
	const profile = new CpuProfilerSession({
		system: loadBlua32ToolingImage(media.system, SYSTEM_ROM_BASE, media.system.index.symbols),
		cartridge: media.cartridge === null ? null : loadBlua32ToolingImage(media.cartridge, CART_ROM_BASE, media.cartridge.index.symbols,
			readBlua32BiosImports(media.system.bytes).base),
	});
	bootHeadlessMachine(machine);
	const frame: HeadlessFrame = currentTime => runCpuProfileHostFrame(machine.frameSession, machine.runtime, machine.presenter, machine.input,
		machine.audioOutput, machine.systemOutput, machine.logOutput, machine.presentation, machine.hostOverlayMenu, profile, currentTime);
	try {
		if (options.mode.kind === 'timeline') await playHeadlessTimeline(machine, clock, frames, options, options.mode.path, frame);
		else await playHeadless(machine, clock, frames, options.ttlMs, frame);
	} finally {
		console.log('[tooling] Fantasy CPU profiler report:');
		console.log(formatCpuProfilerReport(profile.snapshot(), { topPaths: 60, topFunctions: 60 }));
	}
}
