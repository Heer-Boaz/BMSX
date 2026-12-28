import assert from 'node:assert/strict';
import test from 'node:test';
import { Input } from 'bmsx-hosts/common/input/manager';
import { VirtualHeadlessClock } from 'bmsx-hosts/node/headless/clock';
import { HeadlessInputHub } from 'bmsx-hosts/node/headless/input';
import { OffscreenVideoOutput } from 'bmsx-hosts/common/offscreen_video_output';
import { Machine } from 'bmsx-machine/machine/machine';
import { Memory } from 'bmsx-machine/machine/memory/memory';
import type { HeadlessTexture } from 'bmsx-machine/render/backend/backend';
import { HeadlessGPUBackend } from 'bmsx-machine/render/headless/backend';
import { DeviceQuantizeMode } from 'bmsx-machine/render/post/device_quantize/mode';
import { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import { PSX_MACHINE_SPEC } from 'bmsx-spec/bmsx/model';
import { GX_GPU_PCRTC_DISPLAY1_HIGH, GX_GPU_PCRTC_DISPLAY1_LOW, GX_GPU_PCRTC_PMODE_LOW, gxGpuPcrtcRegisterAddress } from 'bmsx-spec/gx/pcrtc';

class LifecycleBackend extends HeadlessGPUBackend {
	readonly live = new Set<HeadlessTexture>();
	readonly clears: boolean[] = [];
	submissions = 0;
	scanouts = 0;
	quantizations = 0;

	override createColorTexture(width: number, height: number, clear: boolean): HeadlessTexture {
		const texture = super.createColorTexture(width, height, clear);
		this.live.add(texture);
		this.clears.push(clear);
		return texture;
	}

	override destroyTexture(texture: HeadlessTexture): void {
		assert.ok(this.live.delete(texture));
	}

	override executeGxGpuPresentation(...args: Parameters<HeadlessGPUBackend['executeGxGpuPresentation']>): void {
		++this.submissions;
		if (args[2] !== null) ++this.scanouts;
		super.executeGxGpuPresentation(...args);
	}

	override renderDeviceQuantize(state: Parameters<HeadlessGPUBackend['renderDeviceQuantize']>[0]): void {
		++this.quantizations;
		super.renderDeviceQuantize(state);
	}
}

function setup() {
	const memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, PSX_MACHINE_SPEC.ramBytes);
	const input = new Input(new VirtualHeadlessClock(), new HeadlessInputHub(), -1);
	const machine = new Machine(memory, input, PSX_MACHINE_SPEC);
	machine.resetDevices();
	const gpu = machine.gxGpu;
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_PMODE_LOW), 0xff21);
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_DISPLAY1_LOW), 0x01800000);
	memory.writeMappedU32LE(gxGpuPcrtcRegisterAddress(GX_GPU_PCRTC_DISPLAY1_HIGH), 7);
	const backend = new LifecycleBackend(PSX_MACHINE_SPEC.gxGpuVramBytes);
	backend.resizePresentationTarget(2, 1);
	const presenter = new VideoPresenter(new OffscreenVideoOutput(2, 1), backend, 2, 1);
	presenter.initialize();
	const upload = (pixels: number) => {
		gpu.writeGp0(0xa0000000);
		gpu.writeGp0(0);
		gpu.writeGp0(0x00010002);
		gpu.writeGp0(pixels);
		machine.scheduler.advanceTo(machine.scheduler.nowCycles + gpu.captureState().pendingCommandCycles);
		gpu.presentReadyFrameOnVblankEdge();
	};
	return { backend, presenter, gpu, upload };
}

test('a hold submits sealed GP0 work without rescanning VRAM or replacing the completed picture', async () => {
	const { backend, presenter, gpu, upload } = setup();
	const committed: number[] = [];
	presenter.setGameFrameObserver({ committed(sequence) {
		assert.equal(backend.latestPresentedFrame.frameIndex, sequence - 1);
		committed.push(sequence);
	} });
	upload(0x03e0001f);
	presenter.present(gpu.readDeviceOutput(), true);
	gpu.retirePresentedCommands();
	const redGreen = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]);
	assert.deepEqual(backend.borrowPresentedPixels(), redGreen);
	upload(0x7fff7c00);
	presenter.deviceQuantizeMode = DeviceQuantizeMode.Rgb565;
	presenter.present(gpu.readDeviceOutput(), false);
	assert.deepEqual((await presenter.captureGameFrame()).pixels, redGreen);
	assert.deepEqual(backend.borrowPresentedPixels(), redGreen);
	assert.equal(backend.submissions, 2);
	assert.equal(backend.scanouts, 1);
	assert.equal(backend.quantizations, 0);
	assert.deepEqual(backend.clears, [false]);
	presenter.present(gpu.readDeviceOutput(), true);
	const blueWhite = new Uint8Array([0, 0, 255, 255, 255, 255, 255, 255]);
	assert.deepEqual((await presenter.captureGameFrame()).pixels, blueWhite);
	presenter.present(gpu.readDeviceOutput(), false);
	assert.deepEqual(backend.borrowPresentedPixels(), blueWhite);
	assert.equal(backend.quantizations, 1);
	assert.equal(backend.live.size, 2);
	assert.equal(backend.scanouts, 2);
	assert.deepEqual(committed, [1, 3]);
	presenter.dispose();
	assert.equal(backend.live.size, 0);
});

test('only an initial hold needs a clear; resize releases display and LUT targets and invalidates capture', () => {
	const { presenter, backend, gpu, upload } = setup();
	upload(0x7fff7c00);
	presenter.present(gpu.readDeviceOutput(), false);
	assert.deepEqual(backend.borrowPresentedPixels(), new Uint8Array([0, 0, 0, 255, 0, 0, 0, 255]));
	assert.throws(() => presenter.captureGameFrame(), /No completed game frame/);
	presenter.deviceQuantizeMode = DeviceQuantizeMode.Msx10Rgb343;
	presenter.present(gpu.readDeviceOutput(), true);
	assert.equal(backend.live.size, 2);
	for (let i = 0; i < 10; ++i) presenter.present(gpu.readDeviceOutput(), true);
	assert.equal(backend.live.size, 2);
	assert.equal(backend.clears.filter(Boolean).length, 1);
	presenter.setScanoutSize(4, 2);
	assert.equal(backend.live.size, 0);
	assert.throws(() => presenter.captureGameFrame(), /No completed game frame/);
	presenter.present(gpu.readDeviceOutput(), false);
	assert.equal(backend.live.size, 1);
	assert.equal(backend.clears.filter(Boolean).length, 2);
	presenter.dispose();
	assert.equal(backend.live.size, 0);
});
