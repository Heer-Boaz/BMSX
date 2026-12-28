import assert from 'node:assert/strict';
import test from 'node:test';
import { Input } from 'bmsx-hosts/common/input/manager';
import { VirtualHeadlessClock } from 'bmsx-hosts/node/headless/clock';
import { HeadlessInputHub } from 'bmsx-hosts/node/headless/input';
import { OffscreenVideoOutput } from 'bmsx-hosts/common/offscreen_video_output';
import { RenderPresentationState } from 'bmsx-hosts/common/presentation_state';
import { serviceNextGxBackendRequest } from 'bmsx-hosts/common/machine_step';
import { Runtime } from 'bmsx-machine/machine/runtime/runtime';
import { GX_GPU_COMMAND_DRAIN_THRESHOLD } from 'bmsx-machine/machine/devices/gx/gpu_command_buffer';
import type { HeadlessTexture } from 'bmsx-machine/render/backend/backend';
import { Host2DKind } from 'bmsx-machine/render/host_overlay/commands';
import { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';
import { DeviceQuantizeMode } from 'bmsx-machine/render/post/device_quantize/mode';
import { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import { GX_GPU_PCRTC_DISPFB1_LOW, GX_GPU_PCRTC_DISPLAY1_HIGH, GX_GPU_PCRTC_DISPLAY1_LOW, GX_GPU_PCRTC_PMODE_LOW, gxGpuPcrtcRegisterAddress } from 'bmsx-spec/gx/pcrtc';

class LifecycleBackend extends HeadlessGPUBackend {
	readonly live = new Set<HeadlessTexture>();
	readonly clears: boolean[] = [];
	framesStarted = 0;
	framesEnded = 0;
	submissions = 0;
	scanouts = 0;
	quantizations = 0;

	override beginFrame(): void {
		++this.framesStarted;
		super.beginFrame();
	}

	override endFrame(): void {
		++this.framesEnded;
		super.endFrame();
	}

	override createColorTexture(width: number, height: number, clear: boolean): HeadlessTexture {
		const texture = super.createColorTexture(width, height, clear);
		this.live.add(texture);
		this.clears.push(clear);
		return texture;
	}

	override destroyTexture(texture: HeadlessTexture): void {
		assert.ok(this.live.delete(texture));
	}

	override executeGxGpuPresentation(...args: Parameters<HeadlessGPUBackend['executeGxGpuPresentation']>): HeadlessTexture | null {
		++this.submissions;
		if (args[2]) ++this.scanouts;
		return super.executeGxGpuPresentation(...args);
	}

	override renderDeviceQuantize(state: Parameters<HeadlessGPUBackend['renderDeviceQuantize']>[0]): void {
		++this.quantizations;
		super.renderDeviceQuantize(state);
	}
}

function setup() {
	const input = new Input(new VirtualHeadlessClock(), new HeadlessInputHub(), -1);
	const runtime = new Runtime({ systemRomBytes: new Uint8Array(0), cartridge: null, machineModel: PSX_MACHINE_SPEC }, input);
	const { machine } = runtime;
	const { memory } = machine;
	const gpu = machine.gxGpu;
	gpu.setTiming(PSX_MACHINE_SPEC.cpuFreqHz, machine.scheduler.nowCycles);
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_PMODE_LOW), 0xff21);
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_DISPLAY1_LOW), 0x01800000);
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_DISPLAY1_HIGH), 7);
	const backend = new LifecycleBackend(PSX_MACHINE_SPEC.gxGpuVramBytes);
	backend.resizePresentationTarget(2, 1);
	const presenter = new VideoPresenter(new OffscreenVideoOutput(2, 1), backend, 2, 1);
	presenter.initialize();
	const submit = (commit: boolean, ...words: number[]) => {
		for (const word of words) gpu.writeGp0(word);
		machine.scheduler.advanceTo(machine.scheduler.nowCycles + gpu.readPcrtcTiming().nextVblankCycleBudget);
		gpu.presentReadyFrameOnVblankEdge();
		presenter.submitScanout(gpu.readDeviceOutput(), commit);
		presenter.present();
		gpu.retirePresentedCommands();
	};
	return { backend, presenter, gpu, memory, submit, runtime };
}

test('a command drain crossing VBlank retains the completed picture until the host draws it', async () => {
	const { runtime, backend, presenter, gpu } = setup();
	const screen = new RenderPresentationState();
	const scheduler = runtime.frameScheduler;
	let previousTick = scheduler.lastTickSequence;
	for (const word of [0xa0000000, 0, 0x00010002, 0x03e0001f]) gpu.writeGp0(word);
	assert.ok(scheduler.runDevicesToNextLogicalTick(runtime.timing.cycleBudgetPerFrame));
	for (let i = 1; i < GX_GPU_COMMAND_DRAIN_THRESHOLD; ++i) {
		for (const word of [0x02ff0000, 0, 0x00010010]) gpu.writeGp0(word);
		assert.equal(scheduler.runDevicesToNextLogicalTick(64), false);
	}
	assert.ok(gpu.backendCommandDrainPending());
	previousTick = screen.latchBeforeService(presenter, runtime, previousTick);
	serviceNextGxBackendRequest(runtime, backend);
	assert.equal(backend.latestPresentedFrame, null);
	assert.equal(presenter.gameFrameSequence, undefined);
	screen.syncAfterRuntimeUpdate(runtime, previousTick);
	screen.requestHeldPresentation();
	assert.ok(screen.presentPending(presenter, runtime));
	assert.equal(backend.latestPresentedFrame.frameIndex, 0);
	assert.deepEqual((await presenter.captureGameFrame()).pixels, new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]));
	assert.ok(scheduler.runDevicesToNextLogicalTick(runtime.timing.cycleBudgetPerFrame));
	screen.syncAfterRuntimeUpdate(runtime, previousTick);
	assert.ok(screen.presentPending(presenter, runtime));
	assert.deepEqual((await presenter.captureGameFrame()).pixels, new Uint8Array([0, 0, 255, 255, 0, 0, 255, 255]));
	presenter.dispose();
});

test('two VBlanks interrupted by GPUREAD publish the latest sealed frame and overlay once', async () => {
	const { runtime, backend, presenter, gpu } = setup();
	const screen = new RenderPresentationState();
	const scheduler = runtime.frameScheduler;
	const committed: number[] = [];
	presenter.setGameFrameObserver({ committed: sequence => committed.push(sequence) });
	let previousTick = scheduler.lastTickSequence;
	for (const colors of [0x03e0001f, 0x7fff7c00]) {
		for (const word of [0xa0000000, 0, 0x00010002, colors]) gpu.writeGp0(word);
		assert.ok(scheduler.runDevicesToNextLogicalTick(runtime.timing.cycleBudgetPerFrame));
		for (const word of [0x02000000, 0, 0x00010010, 0xc0000000, 0, 0x00010002]) gpu.writeGp0(word);
		assert.equal(scheduler.runDevicesToNextLogicalTick(128), false);
		assert.ok(gpu.backendServicePending());
		previousTick = screen.latchBeforeService(presenter, runtime, previousTick);
		serviceNextGxBackendRequest(runtime, backend);
		assert.equal(gpu.readGp0(), 0);
	}
	assert.equal(backend.framesStarted, 1);
	assert.equal(backend.framesEnded, 0);
	assert.equal(backend.scanouts, 2);
	assert.deepEqual(committed, []);
	presenter.setFixedRenderTargetSize(4, 2, 2, 1);
	presenter.hostOverlayQueue.publishOverlayFrame({
		logicalWidth: 2, logicalHeight: 1, commandCount: 1, commandKinds: [Host2DKind.SolidQuad],
		commandRefs: [{ originX: 0, originY: 0, axisXX: 1, axisXY: 0, axisYX: 0, axisYY: 1, color: 0xffffffff }],
	});
	screen.syncAfterRuntimeUpdate(runtime, previousTick);
	assert.ok(screen.presentPending(presenter, runtime));
	assert.equal(backend.framesEnded, 1);
	assert.deepEqual(committed, [1]);
	assert.deepEqual((await presenter.captureGameFrame()).pixels, new Uint8Array([0, 0, 255, 255, 255, 255, 255, 255]));
	assert.deepEqual(backend.borrowPresentedPixels(), new Uint8Array(4 * 2 * 4).fill(255));
	presenter.dispose();
});

test('a hold submits sealed GP0 work without rescanning VRAM or replacing the completed picture', async () => {
	const { backend, presenter, gpu, submit } = setup();
	const committed: number[] = [];
	presenter.setGameFrameObserver({ committed(sequence) {
		assert.equal(backend.latestPresentedFrame.frameIndex, sequence - 1);
		committed.push(sequence);
	} });
	submit(true, 0xa0000000, 0, 0x00010002, 0x03e0001f);
	const redGreen = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]);
	assert.deepEqual(backend.borrowPresentedPixels(), redGreen);
	presenter.deviceQuantizeMode = DeviceQuantizeMode.Rgb565;
	submit(false, 0xa0000000, 0, 0x00010002, 0x7fff7c00);
	assert.deepEqual((await presenter.captureGameFrame()).pixels, redGreen);
	assert.deepEqual(backend.borrowPresentedPixels(), redGreen);
	assert.equal(backend.submissions, 2);
	assert.equal(backend.scanouts, 1);
	assert.equal(backend.quantizations, 0);
	assert.deepEqual(backend.clears, [false]);
	presenter.submitScanout(gpu.readDeviceOutput(), true);
	presenter.present();
	const blueWhite = new Uint8Array([0, 0, 255, 255, 255, 255, 255, 255]);
	assert.deepEqual((await presenter.captureGameFrame()).pixels, blueWhite);
	presenter.submitScanout(gpu.readDeviceOutput(), false);
	presenter.present();
	assert.deepEqual(backend.borrowPresentedPixels(), blueWhite);
	assert.equal(backend.quantizations, 1);
	assert.equal(backend.live.size, 2);
	assert.equal(backend.scanouts, 2);
	assert.deepEqual(committed, [1, 3]);
	presenter.dispose();
	assert.equal(backend.live.size, 0);
});

test('a held scanout survives a clear, a partial upload and a copy over the displayed VRAM', async () => {
	const { backend, presenter, gpu, memory, submit } = setup();
	presenter.crt_postprocessing_enabled = false;
	// Show pixels (21,15) and (22,15) of the 64x64 picture.
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_DISPFB1_LOW), 21 | (15 << 11));
	submit(true, 0x020000ff, 0, 0x00400040);
	// Do not capture the completed image until GP0 has overwritten it.
	for (const [command, held] of [
		[[0x02ff0000, 0, 0x00400040], new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255])],
		[[0xa0000000, 0x000f0016, 0x00010001, 0x03e0], new Uint8Array([0, 0, 255, 255, 0, 0, 255, 255])],
		[[0x80000000, 0x000f0016, 0x000f0015, 0x00010001], new Uint8Array([0, 0, 255, 255, 0, 255, 0, 255])],
	] as const) {
		const sequence = presenter.gameFrameSequence;
		submit(false, ...command);
		assert.equal(presenter.gameFrameSequence, sequence);
		assert.deepEqual(backend.borrowPresentedPixels(), held);
		assert.deepEqual((await presenter.captureGameFrame()).pixels, held);
		presenter.submitScanout(gpu.readDeviceOutput(), true);
		presenter.present();
	}
	assert.deepEqual(backend.borrowPresentedPixels(), new Uint8Array([0, 255, 0, 255, 0, 255, 0, 255]));
	presenter.dispose();
});

test('only an initial hold needs a clear; resize releases display and LUT targets and invalidates capture', () => {
	const { presenter, backend, gpu, submit } = setup();
	submit(false, 0xa0000000, 0, 0x00010002, 0x7fff7c00);
	assert.deepEqual(backend.borrowPresentedPixels(), new Uint8Array([0, 0, 0, 255, 0, 0, 0, 255]));
	assert.throws(() => presenter.captureGameFrame(), /No completed game frame/);
	presenter.deviceQuantizeMode = DeviceQuantizeMode.Msx10Rgb343;
	presenter.submitScanout(gpu.readDeviceOutput(), true);
	presenter.present();
	assert.equal(backend.live.size, 2);
	for (let i = 0; i < 10; ++i) {
		presenter.submitScanout(gpu.readDeviceOutput(), true);
		presenter.present();
	}
	assert.equal(backend.live.size, 2);
	assert.equal(backend.clears.filter(Boolean).length, 1);
	presenter.setScanoutSize(4, 2);
	assert.equal(backend.live.size, 0);
	assert.throws(() => presenter.captureGameFrame(), /No completed game frame/);
	presenter.submitScanout(gpu.readDeviceOutput(), false);
	presenter.present();
	assert.equal(backend.live.size, 1);
	assert.equal(backend.clears.filter(Boolean).length, 2);
	presenter.dispose();
	assert.equal(backend.live.size, 0);
});
