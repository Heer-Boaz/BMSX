import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CPU } from '../../machine/ts/machine/cpu/cpu';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import { DmaController } from '../../machine/ts/machine/devices/dma/controller';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import { MAPPED_BUS_INSTRUCTION_FETCH, MAPPED_BUS_MASTER_CPU, mappedBusSignalsForCartridgeSlot } from '../../machine/ts/machine/memory/bus_signals';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { DeviceScheduler } from '../../machine/ts/machine/scheduler/device';
import { IO_CART_SELECT } from '../../machine/ts/spec/bmsx/io';
import { CART_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';

test('instruction fetch select retains data selector and explicit cartridge socket selection', () => {
	const memory = new Memory({ systemRom: new Uint8Array(0), cartridgeSlots: [
		{ rom: new Uint8Array([0x11, 0x22, 0x33, 0x44]), ramByteCount: null, mailboxPresent: false },
		{ rom: new Uint8Array([0x55, 0x66, 0x77, 0x88]), ramByteCount: null, mailboxPresent: false },
	] }, PSX_MACHINE_SPEC.ramBytes);
	const irq = new IrqController(memory);
	const cpu = new CPU(memory, irq, new ExecutionAddressSpace(memory), CpuExecutionBackend.Interpreter);
	const dma = new DmaController(memory, cpu, irq, new DeviceScheduler(cpu));
	memory.cartridgeController.connect(memory, irq, dma);
	for (const selected of [0, 1]) {
		memory.writeMappedU32LE(IO_CART_SELECT, selected);
		const expected = selected === 0 ? 0x44332211 : 0x88776655;
		assert.equal(memory.readMappedBusU32LE(CART_ROM_BASE, MAPPED_BUS_MASTER_CPU), expected);
		assert.equal(memory.readMappedBusU32LE(CART_ROM_BASE, MAPPED_BUS_MASTER_CPU | MAPPED_BUS_INSTRUCTION_FETCH), expected);
		for (const slot of [0, 1]) {
			const signals = mappedBusSignalsForCartridgeSlot(slot);
			assert.equal(memory.readMappedBusU32LE(CART_ROM_BASE, signals | MAPPED_BUS_INSTRUCTION_FETCH), slot === 0 ? 0x44332211 : 0x88776655);
		}
	}
});
