import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captureAddress } from '../../../toolchain/ts/firmware/stock_closure';
import { isOpen } from '../../../toolchain/ts/firmware/stock_upvalue';
import { valuePayload } from '../../../machine/ts/machine/cpu/value';
import { readStockGlobalValue } from '../../../toolchain/ts/firmware/stock_global_bank';
import { StockStringIndex } from '../../../toolchain/ts/firmware/stock_string_index';
import { writeLE32 } from '../../../machine/ts/common/endian';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { BLUA32_FUNCTION_FLAGS_OFFSET, BLUA32_FUNCTION_STATIC } from '../../../machine/ts/spec/blua32/image_format';
import { CART_ROM_BASE, CPU_IRQ_VECTOR_ADDRESS } from '../../../machine/ts/spec/bmsx/memory_map';
import { IO_IRQ_ACK, IO_IRQ_MASK, IRQ_VBLANK } from '../../../machine/ts/spec/bmsx/io';
import { BMSX_ROM_HEADER_BLUA32_IRQ_FUNCTION_ADDRESS_OFFSET } from '../../../machine/ts/spec/bmsx/rom_header';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { compileCartlibProgram } from '../../helpers/cartlib_cpu';
import { cartridgeSlots } from '../../helpers/cartridge';

const source = `module<entry>
bss phase: word
function irq()
	local status<const>, epc<const> = cop0.status, cop0.epc
	mem[${IO_IRQ_ACK}] = ${IRQ_VBLANK}
mem[${IO_IRQ_MASK}] = 0
	local child = 1
	saved_capture = function() return child end
	child = 73
	cop0.status, cop0.epc = status, epc
	blua32.rfe()
end
mem[${IO_IRQ_MASK}] = 0
*phase = 1
halt_until_irq
*phase = saved_capture()
while true do halt_until_irq end`;

for (const optLevel of [0, 3] as const) test(`an escaped IRQ local survives guest cleanup before RFE at O${optLevel}`, () => {
	const { images } = compileCartlibProgram(source, { optLevel });
	const { metadata } = images.cartSymbols;
	const index = metadata.functionIds.findIndex(id => id.endsWith('/decl:irq'));
	const vector = images.cartImage.functions[index];
	assert.ok(metadata.softwareFramesByFunction[index]!.calls.some(call => call.biosTarget?.exportPathKey === 'close_scope'));
	const cart = images.cartRomBytes;
	writeLE32(cart, BMSX_ROM_HEADER_BLUA32_IRQ_FUNCTION_ADDRESS_OFFSET, vector.address);
	writeLE32(cart, vector.address - CART_ROM_BASE + BLUA32_FUNCTION_FLAGS_OFFSET, vector.flags | BLUA32_FUNCTION_STATIC);
	const runtime = new Runtime({ systemRomBytes: images.systemRomBytes, cartridgeSlots: cartridgeSlots(cart), machineModel: PSX_MACHINE_SPEC },
		{ sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} });
	runtime.boot();
	const { cpu, memory, irqController, gxGpu } = runtime.machine;
	const tick = () => {
		if (gxGpu.backendCommandDrainPending()) gxGpu.retireExecutedCommands();
		runtime.frameScheduler.runCyclesToNextLogicalTick(65536);
	};
	const phase = images.cartImage.header.bssAddress;
	for (let i = 0; i < 1024 && memory.readRamRecordWord(phase) !== 1; ++i) tick();
	assert.equal(memory.readRamRecordWord(phase), 1);
	const owner = cpu.activeThread, depth = owner.frameDepth;
	const valueEnd = owner.stackTop + vector.maxStack;
	if (!owner.frameSpaceFits(valueEnd, 1)) {
		cpu.requestRegisterWindow(valueEnd, depth + 1);
		for (let i = 0; i < 1024 && cpu.fixedInterruptActive(); ++i) cpu.runUntilDepth(depth, 65536, owner.address);
	}
	assert.ok(owner.frameSpaceFits(valueEnd, 1));
	memory.writeRamRecordWord(CPU_IRQ_VECTOR_ADDRESS, 0);
	memory.writeMappedWord(IO_IRQ_MASK, IRQ_VBLANK);
	irqController.raise(IRQ_VBLANK);
	assert.ok(cpu.enterPendingInterrupt());
	for (let i = 0; i < 1024 && memory.readRamRecordWord(phase) === 1; ++i) cpu.runUntilDepth(0, 65536);
	assert.equal(memory.readRamRecordWord(phase), 73);
	const saved = new StockStringIndex(memory).find('saved_capture')!;
	const closure = valuePayload(readStockGlobalValue(memory, saved));
	assert.equal(isOpen(memory, captureAddress(memory, closure, 0)), false);
});
