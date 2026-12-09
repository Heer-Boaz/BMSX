import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as io from '../../machine/ts/spec/bmsx/io';
import * as map from '../../machine/ts/spec/bmsx/memory_map';
import * as gp0 from '../../machine/ts/spec/gx/gp0';
import * as gp1 from '../../machine/ts/spec/gx/gp1';
import * as pcrtc from '../../machine/ts/spec/gx/pcrtc';
import { PSX_MACHINE_SPEC as spec } from '../../machine/ts/spec/bmsx/model';
import { CPU } from '../../machine/ts/machine/cpu/cpu';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import { DmaController } from '../../machine/ts/machine/devices/dma/controller';
import { GxGpu, GX_GPU_SERVICE_RUNTIME_EDGE_MASK, GX_GPU_STATUS_GPU_IDLE, type GxGpuState } from '../../machine/ts/machine/devices/gx/gpu';
import { GX_GPU_PCRTC_RUNTIME_EDGE_VBLANK_BEGIN } from '../../machine/ts/machine/devices/gx/gpu_pcrtc';
import { GX_GPU_READBACK_PENDING } from '../../machine/ts/machine/devices/gx/gpu_command_buffer';
import { GX_GPU_COMMAND_RUN_AHEAD_CYCLES } from '../../machine/ts/machine/devices/gx/gpu_command_timing';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { DEVICE_SERVICE_DMA, DEVICE_SERVICE_GPU, DeviceScheduler } from '../../machine/ts/machine/scheduler/device';
import { cartridgeSlots } from '../helpers/cartridge';

function fixture() {
	const memory = new Memory({ systemRom: new Uint8Array(8), cartridgeSlots: cartridgeSlots(new Uint8Array(8)) }, spec.ramBytes);
	const irq = new IrqController(memory), cpu = new CPU(memory, irq, new ExecutionAddressSpace(memory));
	// DMA command words occupy the static page at offset 0x1000.
	assert.equal(cpu.heapAllocator.setFloor(map.DYNAMIC_RAM_BASE + 0x2000), true);
	const scheduler = new DeviceScheduler(cpu), dma = new DmaController(memory, cpu, irq, scheduler);
	const gpu = new GxGpu(memory, cpu, irq, scheduler, dma, spec.gxGpuVramBytes);
	memory.cartridgeController.connect(memory, irq, dma);
	dma.reset(); memory.cartridgeController.reset(); gpu.reset(); irq.reset();
	dma.setTiming(1, 40, 1, 1, 0, 0);
	const mode = pcrtc.gxGpuPcrtcRegisterAddress(pcrtc.GX_GPU_PCRTC_SMODE1_LOW);
	memory.writeMappedU32LE(mode, memory.readMappedU32LE(mode) | pcrtc.GX_GPU_PCRTC_SMODE1_SINT);
	gpu.onService(0);
	return { memory, irq, cpu, scheduler, dma, gpu };
}
type Fixture = ReturnType<typeof fixture>;
const gouraudTexturedQuad = [
	0x3c0000ff, 0, 0, 0x0000ff00, 8, 0x01000008,
	0x00ff0000, 0x00080000, 0x00080000, 0x00ffffff, 0x00080008, 0x00080008,
];
function submitDmaCommands(h: Fixture, words: readonly number[], setupDrawingArea = true): void {
	if (setupDrawingArea) h.gpu.writeGp0((gp0.GX_GPU_GP0_DRAWING_AREA_BOTTOM_RIGHT << 24) | (255 << 10) | 255);
	h.gpu.writeGp1((gp1.GX_GPU_GP1_DMA_DIRECTION << 24) | gp0.GX_GPU_DMA_DIRECTION_CPU_TO_GP0);
	const source = map.DYNAMIC_RAM_BASE + 0x1000;
	for (let i = 0; i < words.length; ++i) h.memory.writeU32(source + 4 * i, words[i]);
	h.memory.writeMappedU32LE(io.IO_DMA0_READ_ADDR, source);
	h.memory.writeMappedU32LE(io.IO_DMA0_TRANSFER_COUNT, words.length);
	h.memory.writeMappedU32LE(io.IO_DMA0_CONTROL, io.DMA_ROUTE_TO_GPU);
	h.memory.writeMappedU32LE(io.IO_DMA0_TRIGGER, io.DMA_TRIGGER_START);
	for (let i = 0; i < 512 && h.memory.readIoU32(io.IO_DMA0_STATUS) !== io.DMA_STATUS_DONE; ++i) step(h);
	assert.equal(h.memory.readIoU32(io.IO_DMA0_STATUS), io.DMA_STATUS_DONE, 'the entire command burst reaches the GPU');
}
function irqRaised(h: Fixture): boolean {
	return (h.memory.readIoU32(io.IO_IRQ_FLAGS) & io.IRQ_GPU) !== 0;
}
function runToIrq(h: Fixture): void {
	for (let i = 0; i < 512 && !irqRaised(h); ++i) step(h);
	assert.equal(irqRaised(h), true, 'the bounded command stream reaches its IRQ');
}
// Runs every GPU event up to an absolute cycle.
function advance(h: Fixture, cycle: number): void {
	while (h.scheduler.nextDeadline() <= cycle) {
		const deadline = h.scheduler.nextDeadline();
		h.scheduler.advanceTo(deadline);
		while (h.scheduler.hasDueTimer()) {
			assert.equal(h.scheduler.popDueTimer(), DEVICE_SERVICE_GPU);
			const edge = h.gpu.onService(deadline) & GX_GPU_SERVICE_RUNTIME_EDGE_MASK;
			if (edge === GX_GPU_PCRTC_RUNTIME_EDGE_VBLANK_BEGIN) h.gpu.presentReadyFrameOnVblankEdge();
		}
	}
	h.scheduler.advanceTo(cycle);
}
function idle(h: Fixture): boolean {
	return (h.gpu.readStatus() & GX_GPU_STATUS_GPU_IDLE) !== 0;
}
function restoreInto(target: Fixture, gpuState: GxGpuState, dmaState: ReturnType<DmaController['captureState']>, cycle: number): void {
	target.scheduler.advanceTo(cycle);
	target.dma.restoreState(dmaState, cycle); target.gpu.restoreState(gpuState);
	target.dma.postLoad(); target.gpu.synchronizeDmaRequest();
}
function enqueue(h: Fixture, fills: number, irq = true): void {
	for (let i = 0; i < fills; ++i) for (const word of [0x020000ff, 0, 0x00010001]) h.gpu.writeGp0(word);
	if (irq) h.gpu.writeGp0(0x1f000000);
}
function step(h: Fixture): void {
	const cycle = h.scheduler.nextDeadline();
	assert.notEqual(cycle, Number.MAX_SAFE_INTEGER, 'a required device event is scheduled');
	h.scheduler.advanceTo(cycle);
	while (h.scheduler.hasDueTimer()) {
		const kind = h.scheduler.popDueTimer();
		if (kind === DEVICE_SERVICE_GPU) h.gpu.onService(cycle);
		else if (kind === DEVICE_SERVICE_DMA) h.dma.onService(cycle);
		else assert.fail(`unexpected device service ${kind}`);
	}
}

// A 1x1 fill costs 29 cycles, a 1x16 fill 111 and a 1x100 fill 573. The device
// accepts a command while at most 64 cycles of accepted work remain; the GP0
// interrupt and VRAM-to-CPU commands wait for all of it.
const yGate = (gp1.GX_GPU_GP1_VRAM_Y_ADDRESS_EXTENSION << 24) | 1;
const polylineEnd = 0x50005000;
function longPackets(count: number): number[] {
	const words: number[] = [];
	for (let i = 0; i < count; ++i) words.push(...gouraudTexturedQuad);
	return words;
}
function flatPolyline(segments: number): number[] {
	const words = [0x480000ff, 0x00080008];
	for (let vertex = 1; vertex <= segments; ++vertex) words.push((vertex & 1) === 0 ? 0x00080008 : 0x00080018);
	return words;
}

test('the GP0 interrupt waits for all accepted work', () => {
	const h = fixture(); enqueue(h, 4);
	advance(h, 115);
	assert.equal(irqRaised(h), false);
	advance(h, 116);
	assert.equal(irqRaised(h), true);
});

test('a full FIFO blocks the CPU until a queued word enters the run-ahead window', () => {
	const h = fixture();
	for (const word of [0x020000ff, 0, 0x00640001]) h.gpu.writeGp0(word);
	for (let i = 0; i < gp0.GX_GPU_COMMAND_FIFO_WORD_CAPACITY; ++i) h.gpu.writeGp0(0xe1000000);
	assert.equal(h.memory.mappedWriteReady(io.IO_GX_GPU_GP0), false);
	advance(h, 508);
	assert.equal(h.memory.mappedWriteReady(io.IO_GX_GPU_GP0), false);
	advance(h, 509);
	assert.equal(h.memory.mappedWriteReady(io.IO_GX_GPU_GP0), true);
});

test('a GP1 query/ack before the marker does not execute the IRQ ahead of time', () => {
	const h = fixture(); enqueue(h, 4);
	advance(h, 10);
	h.gpu.readStatus();
	h.gpu.writeGp1((gp1.GX_GPU_GP1_GET_GPU_INFO << 24) | 7);
	h.gpu.writeGp1(gp1.GX_GPU_GP1_ACK_INTERRUPT << 24);
	assert.equal(irqRaised(h), false);
	runToIrq(h);
	assert.equal(h.scheduler.nowCycles, 116);
});

test('GP1 FIFO reset discards a queued IRQ and keeps the accepted fills\' time', () => {
	const h = fixture(); enqueue(h, 4);
	advance(h, 10);
	h.gpu.writeGp1(gp1.GX_GPU_GP1_CLEAR_FIFO << 24);
	assert.equal(irqRaised(h), false);
	advance(h, 86);
	assert.equal(idle(h), false, 'accepted fills keep their time');
	advance(h, 1000);
	assert.equal(idle(h), true);
	assert.equal(irqRaised(h), false, 'the discarded IRQ never starts');
});

test('save/restore at mid-command preserves the raw queue and the future IRQ edge', () => {
	const h = fixture(); enqueue(h, 4);
	advance(h, 10);
	const gpuState = h.gpu.captureState();
	const restored = fixture();
	restoreInto(restored, gpuState, h.dma.captureState(), 10);
	assert.deepEqual(restored.gpu.captureState().gp0FifoWords, gpuState.gp0FifoWords);
	runToIrq(restored);
	assert.equal(restored.scheduler.nowCycles, 116);
});

test('a DMA tail blocked on full GP0 ingress completes when the ingress frees', () => {
	const h = fixture();
	h.gpu.writeGp1((gp1.GX_GPU_GP1_DMA_DIRECTION << 24) | gp0.GX_GPU_DMA_DIRECTION_CPU_TO_GP0);
	for (const word of [0x020000ff, 0, 0x00640001]) h.gpu.writeGp0(word);
	const source = map.DYNAMIC_RAM_BASE + 0x1000, count = gp0.GX_GPU_DMA_INGRESS_WORD_CAPACITY + 1;
	for (let i = 0; i < count; ++i) h.memory.writeU32(source + 4 * i, 0xe1000000);
	h.memory.writeMappedU32LE(io.IO_DMA0_READ_ADDR, source);
	h.memory.writeMappedU32LE(io.IO_DMA0_TRANSFER_COUNT, count);
	h.memory.writeMappedU32LE(io.IO_DMA0_CONTROL, io.DMA_ROUTE_TO_GPU);
	h.memory.writeMappedU32LE(io.IO_DMA0_TRIGGER, io.DMA_TRIGGER_START);
	step(h);
	assert.equal(h.memory.readIoU32(io.IO_DMA0_STATUS), io.DMA_STATUS_BUSY);
	assert.equal(h.dma.cpuBusHeld(), false, 'DMA waits for occupied GP0 ingress');
	for (let i = 0; i < 300 && h.memory.readIoU32(io.IO_DMA0_STATUS) === io.DMA_STATUS_BUSY; ++i) step(h);
	assert.equal(h.memory.readIoU32(io.IO_DMA0_STATUS), io.DMA_STATUS_DONE);
});

test('a queued C0 readback starts when the accepted fills are complete', () => {
	const h = fixture(); enqueue(h, 4, false);
	for (const word of [0xc0000000, 0, 0x00010001]) h.gpu.writeGp0(word);
	advance(h, 115);
	assert.equal(h.gpu.captureState().commandBuffer.readbackPhase, 0);
	advance(h, 116);
	assert.equal(h.gpu.captureState().commandBuffer.readbackPhase, GX_GPU_READBACK_PENDING);
});

test('a deep DMA command block raises its IRQ at the exact cycle', () => {
	const h = fixture(), fills = 84;
	const words: number[] = [];
	for (let i = 0; i < fills; ++i) words.push(0x020000ff, 0, 0x00010001);
	words.push(0x1f000000);
	// The interrupt follows the fills' accumulated time, however the block arrives.
	h.gpu.writeGp1((gp1.GX_GPU_GP1_DMA_DIRECTION << 24) | gp0.GX_GPU_DMA_DIRECTION_CPU_TO_GP0);
	const source = map.DYNAMIC_RAM_BASE + 0x1000;
	for (let i = 0; i < words.length; ++i) h.memory.writeU32(source + 4 * i, words[i]);
	h.memory.writeMappedU32LE(io.IO_DMA0_READ_ADDR, source);
	h.memory.writeMappedU32LE(io.IO_DMA0_TRANSFER_COUNT, words.length);
	h.memory.writeMappedU32LE(io.IO_DMA0_CONTROL, io.DMA_ROUTE_TO_GPU);
	h.memory.writeMappedU32LE(io.IO_DMA0_TRIGGER, io.DMA_TRIGGER_START);
	step(h);
	const irqCycle = h.scheduler.nowCycles + fills * 29;
	runToIrq(h);
	assert.equal(h.scheduler.nowCycles, irqCycle);
	assert.equal(h.gpu.captureState().commandBuffer.commandCount, fills);
});

test('twenty long DMA packets keep their words and the exact IRQ cycle', () => {
	const h = fixture(), words = longPackets(20);
	submitDmaCommands(h, [...words, 0x1f000000]);
	runToIrq(h);
	assert.equal(h.scheduler.nowCycles, 7122);
	assert.deepEqual(h.gpu.captureState().commandBuffer.words, words);
});

test('DMA header NOPs are skipped without command time; NOP-like parameters stay packet data', () => {
	const h = fixture(), nops = [0, 0x04001234, 0xe700ffff];
	const words: number[] = [], expected: number[] = [];
	for (let i = 0; i < 18; ++i) {
		words.push(nops[i % nops.length], ...gouraudTexturedQuad);
		expected.push(...gouraudTexturedQuad);
	}
	words.push(0x1f000000);
	submitDmaCommands(h, words);
	const dmaDone = h.scheduler.nowCycles;
	runToIrq(h);
	assert.equal(h.scheduler.nowCycles, dmaDone + 18 * 330);
	assert.deepEqual(h.gpu.captureState().commandBuffer.words, expected);
});

test('FIFO reset drops queued DMA input; new work follows the accepted packet', () => {
	const h = fixture();
	submitDmaCommands(h, [...longPackets(20), 0x1f000000]);
	advance(h, h.scheduler.nowCycles + 10);
	h.gpu.writeGp1(gp1.GX_GPU_GP1_CLEAR_FIFO << 24);
	const cleared = h.gpu.captureState();
	assert.deepEqual(cleared.gp0FifoWords, []);
	assert.deepEqual(cleared.gp0DmaIngressWords, []);
	assert.equal(irqRaised(h), false);
	assert.equal(cleared.pendingCommandCycles, 320, 'the accepted packet keeps its time');
	const resetCycle = h.scheduler.nowCycles;
	enqueue(h, 1);
	runToIrq(h);
	assert.equal(h.scheduler.nowCycles, resetCycle + 320 + 29);
});

test('restore in the middle of a DMA command block reaches the original IRQ edge', () => {
	const h = fixture();
	submitDmaCommands(h, [...longPackets(20), 0x1f000000]);
	advance(h, h.scheduler.nowCycles + 10);
	const gpuState = h.gpu.captureState();
	const restored = fixture();
	restoreInto(restored, gpuState, h.dma.captureState(), h.scheduler.nowCycles);
	const restoredState = restored.gpu.captureState();
	assert.deepEqual(restoredState.gp0FifoWords, gpuState.gp0FifoWords);
	assert.deepEqual(restoredState.gp0DmaIngressWords, gpuState.gp0DmaIngressWords);
	assert.equal(restoredState.pendingCommandCycles, gpuState.pendingCommandCycles);
	runToIrq(restored); runToIrq(h);
	assert.equal(restored.scheduler.nowCycles, 7122);
	assert.equal(h.scheduler.nowCycles, 7122);
	assert.deepEqual(restored.gpu.captureState().commandBuffer, h.gpu.captureState().commandBuffer);
});

test('clipped lines cost no command time and keep their operation words', () => {
	const h = fixture();
	const words = [0x020000ff, 0, 0x00010001];
	for (let i = 0; i < 48; ++i) words.push(0x400000ff, 0x012c012c, 0x012d012d);
	words.push(...gouraudTexturedQuad);
	submitDmaCommands(h, [...words, 0x1f000000]);
	const dmaDone = h.scheduler.nowCycles;
	runToIrq(h);
	assert.equal(h.scheduler.nowCycles, dmaDone + 29 + 330);
	assert.deepEqual(h.gpu.captureState().commandBuffer.words, words);
});

for (const gouraud of [false, true]) {
	test(`${gouraud ? 'Gouraud' : 'flat'} polyline segments keep raw payload and exact IRQ timing`, () => {
		const h = fixture(), segments = 80, colors = [0x1f000011, 0x00000022, 0xe7000033, 0x04000044];
		const words = [gouraud ? 0x580000ff : 0x480000ff, 0x00080008];
		for (let vertex = 1; vertex <= segments; ++vertex) {
			if (gouraud) words.push(colors[(vertex - 1) & 3]);
			words.push(gouraud && vertex === 16 ? polylineEnd : (vertex & 1) === 0 ? 0x00080008 : 0x00080018);
		}
		words.push(polylineEnd, 0, 0xe7001234, 0x1f000000);
		assert.ok(words.length <= 256);
		submitDmaCommands(h, words);
		const start = h.scheduler.nowCycles;
		assert.equal(irqRaised(h), false, 'IRQ-shaped colors remain payload');
		runToIrq(h);
		assert.equal(h.scheduler.nowCycles, start + 17 + (segments - 1) * 9 + (gouraud ? 8 : 0));
		const actual = h.gpu.captureState().commandBuffer;
		assert.equal(actual.commandCount, segments);
		if (gouraud) {
			assert.equal(actual.words[actual.commandWordStart[15] + 3], polylineEnd, 'terminator-shaped position remains position data');
			for (let segment = 0; segment < segments; ++segment) {
				assert.equal(actual.words[actual.commandWordStart[segment] + 2], colors[segment & 3]);
			}
		}
	});
}

test('restore inside an open flat polyline reaches the exact IRQ', () => {
	const h = fixture(), segments = 80;
	submitDmaCommands(h, [...flatPolyline(segments), polylineEnd, 0, 0xe7001234, 0x1f000000]);
	const start = h.scheduler.nowCycles;
	advance(h, start + 5);
	const state = h.gpu.captureState();
	assert.equal(state.gp0PolylineOpcode, 0x48);
	assert.ok(state.pendingCommandCycles > GX_GPU_COMMAND_RUN_AHEAD_CYCLES, 'capture retains the accepted segments\' time');
	const restored = fixture();
	restoreInto(restored, state, h.dma.captureState(), start + 5);
	assert.deepEqual(restored.gpu.captureState().gp0FifoWords, state.gp0FifoWords);
	assert.deepEqual(restored.gpu.captureState().gp0DmaIngressWords, state.gp0DmaIngressWords);
	runToIrq(restored); runToIrq(h);
	assert.equal(restored.scheduler.nowCycles, start + 17 + (segments - 1) * 9);
	assert.equal(h.scheduler.nowCycles, restored.scheduler.nowCycles);
	assert.deepEqual(restored.gpu.captureState().commandBuffer, h.gpu.captureState().commandBuffer);
});

test('an open Gouraud polyline executes before its terminator and restores a pending raw continuation color', () => {
	const h = fixture();
	for (const word of [0xe403fcff, 0x580000ff, 0x00080008, 0x1f000011, 0x00080018]) h.gpu.writeGp0(word);
	advance(h, 18); h.gpu.readStatus();
	const open = h.gpu.captureState();
	assert.equal(open.gp0PolylineOpcode, 0x58);
	assert.equal(open.commandBuffer.commandCount, 1, 'the first segment executes without any terminator');
	h.gpu.writeGp0(0xe7000033);
	const state = h.gpu.captureState();
	assert.equal(state.gp0PolylinePayloadPhase, 1);
	assert.equal(state.gp0PolylineNextColorWord, 0xe7000033);
	const restored = fixture();
	restoreInto(restored, state, h.dma.captureState(), 18);
	assert.equal(restored.gpu.captureState().gp0PolylineNextColorWord, 0xe7000033);
	const words = [polylineEnd];
	for (let vertex = 0; vertex < 40; ++vertex) {
		words.push((vertex & 1) !== 0 ? 0x04000044 : 0x1f000011, (vertex & 1) !== 0 ? 0x00080008 : 0x00080018);
	}
	words.push(polylineEnd, 0, 0xe7001234, 0x1f000000);
	submitDmaCommands(h, words, false); submitDmaCommands(restored, words, false);
	const start = restored.scheduler.nowCycles;
	assert.equal(irqRaised(restored), false, 'opcode-looking colors do not raise IRQ');
	runToIrq(restored); runToIrq(h);
	assert.equal(restored.scheduler.nowCycles, start + 13 + 13 + 39 * 9);
	assert.equal(h.scheduler.nowCycles, restored.scheduler.nowCycles);
	const actual = restored.gpu.captureState().commandBuffer;
	assert.deepEqual(actual, h.gpu.captureState().commandBuffer);
	assert.equal(actual.words[actual.commandWordStart[1] + 2], 0xe7000033);
	assert.equal(actual.words[actual.commandWordStart[1] + 3], polylineEnd);
});

test('a GP1 Y-gate change applies to polyline segments accepted after it', () => {
	const h = fixture(), segments = 40;
	submitDmaCommands(h, [...flatPolyline(segments), polylineEnd, 0, 0xe7001234, 0x1f000000]);
	advance(h, h.scheduler.nowCycles + 1);
	const accepted = h.gpu.captureState().commandBuffer.commandCount;
	assert.ok(accepted !== 0 && accepted < segments, 'only the segments inside the run-ahead window are accepted');
	h.gpu.writeGp1(yGate);
	runToIrq(h);
	const latches = h.gpu.captureState().commandBuffer.commandVramYAddressExtensionWord;
	assert.equal(latches.length, segments);
	for (let segment = 0; segment < segments; ++segment) assert.equal(latches[segment], segment < accepted ? 0 : 1);
});

test('a C0 behind a polyline starts at the exact polyline completion and holds a later IRQ', () => {
	const h = fixture(), segments = 20;
	submitDmaCommands(h, [...flatPolyline(segments), polylineEnd, 0xc0000000, 0x00080008, 0x00010001, 0x1f000000]);
	const start = h.scheduler.nowCycles;
	for (let event = 0; event < 64 && h.gpu.captureState().commandBuffer.readbackPhase === 0; ++event) step(h);
	assert.equal(h.scheduler.nowCycles, start + 17 + (segments - 1) * 9);
	const state = h.gpu.captureState().commandBuffer;
	assert.equal(state.readbackPhase, GX_GPU_READBACK_PENDING);
	assert.equal(state.readbackFenceCommandCount, state.commandCount);
	assert.equal(state.commandCount, segments + 1);
	assert.equal(irqRaised(h), false, 'pending readback prevents the later IRQ');
});

test('queued commands latch a GP1 Y-gate change; the accepted fill keeps its own', () => {
	const h = fixture();
	const initial = h.gpu.captureState();
	initial.drawingAreaBottomRightWord = (1023 << 10) | 1023;
	h.gpu.restoreState(initial);
	// The 111-cycle fill keeps the following commands outside the window until cycle 47.
	for (const word of [0x020000ff, 0, 0x00100001, 0x600000ff, 512 << 16, 0x00020004, 0x0200ff00, 0, 0x00010001, 0x1f000000]) {
		h.memory.writeMappedU32LE(io.IO_GX_GPU_GP0, word);
	}
	advance(h, 10);
	h.gpu.writeGp1(yGate);
	advance(h, 151);
	assert.equal(irqRaised(h), false);
	advance(h, 152);
	assert.equal(irqRaised(h), true);
	assert.deepEqual(h.gpu.captureState().commandBuffer.commandVramYAddressExtensionWord, [0, 1, 1]);
});

for (const action of [pcrtc.GX_GPU_PCRTC_CSR_FLUSH, pcrtc.GX_GPU_PCRTC_CSR_RESET]) {
	test(`PCRTC CSR action ${action} keeps accepted work and discards queued input`, () => {
		for (const cycle of [10, 59, 70]) {
			const h = fixture();
			for (const word of [0x020000ff, 0, 0x00010001, 0xe1000123, 0x0200ff00, 0, 0x00010001]) h.memory.writeMappedU32LE(io.IO_GX_GPU_GP0, word);
			advance(h, cycle);
			h.memory.writeMappedU32LE(pcrtc.gxGpuPcrtcRegisterAddress(pcrtc.GX_GPU_PCRTC_CSR_LOW), action);
			const state = h.gpu.captureState();
			assert.equal(state.commandBuffer.commandCount, 2);
			assert.equal(state.pendingCommandCycles, cycle < 59 ? 59 - cycle : 0);
			assert.equal(state.drawModeWord, action === pcrtc.GX_GPU_PCRTC_CSR_FLUSH ? 0x123 : 0);
			assert.deepEqual(state.gp0FifoWords, []);
			advance(h, 70);
			assert.equal(idle(h), true, 'retained drawing completes after its original interval');
		}
	});
}

test('a PCRTC field edge changes the latch of the packet accepted after it', () => {
	const h = fixture();
	const initial = h.gpu.captureState();
	initial.drawingAreaBottomRightWord = (1023 << 10) | 1023;
	h.gpu.restoreState(initial);
	h.gpu.setTiming(1_000_000, 0);
	const mode = pcrtc.gxGpuPcrtcRegisterAddress(pcrtc.GX_GPU_PCRTC_SMODE1_LOW);
	h.memory.writeMappedU32LE(mode, h.memory.readMappedU32LE(mode) & ~pcrtc.GX_GPU_PCRTC_SMODE1_SINT);
	h.memory.writeMappedU32LE(pcrtc.gxGpuPcrtcRegisterAddress(pcrtc.GX_GPU_PCRTC_SMODE2_LOW), pcrtc.GX_GPU_PCRTC_SMODE2_INT);
	const syncv = pcrtc.gxGpuPcrtcRegisterAddress(pcrtc.GX_GPU_PCRTC_SYNCV_LOW);
	h.memory.writeMappedU32LE(syncv, (h.memory.readMappedU32LE(syncv) & ~0x3ff) | 5);
	h.gpu.onService(0);
	h.gpu.writeGp1((gp1.GX_GPU_GP1_DISPLAY_MODE << 24) | 0x24);
	for (const word of [0x020000ff, 0, 0x01ff03ff, 0x600000ff, 0, 0x00050004, 0x1f000000]) h.memory.writeMappedU32LE(io.IO_GX_GPU_GP0, word);
	advance(h, 40_000);
	const parities = h.gpu.captureState().commandBuffer.commandSkippedLineParity;
	assert.notEqual(parities[0], parities[1]);
	assert.equal(irqRaised(h), true);
});
