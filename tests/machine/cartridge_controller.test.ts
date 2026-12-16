import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { writeLE32 } from '../../machine/ts/common/endian';
import {
	DMA_ROUTE_COPY,
	DMA_TRIGGER_START,
	IO_CART_RAM_BYTE_COUNT,
	IO_CART_ROM_BYTE_COUNT,
	IO_CART_STATUS,
	IO_DMA0_CONTROL,
	IO_DMA0_READ_ADDR,
	IO_DMA0_TRANSFER_COUNT,
	IO_DMA0_TRIGGER,
	IO_DMA0_WRITE_ADDR,
	IO_IRQ_ACK,
	IO_IRQ_FLAGS,
	BUS_FAULT_UNMAPPED,
	IO_SYS_BUS_FAULT_CODE,
	IO_SYS_BUS_FAULT_ADDR,
	IRQ_CARTRIDGE,
} from '../../machine/ts/spec/bmsx/io';
import { CPU } from '../../machine/ts/machine/cpu/cpu';
import { ExecutionAddressSpace } from '../../machine/ts/machine/execution_address_space';
import {
	CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER,
	CARTRIDGE_MAILBOX_CONTROL_OFFSET,
	CARTRIDGE_MAILBOX_DATA_OFFSET,
	CARTRIDGE_MAILBOX_IRQ_ACK_OFFSET,
	CARTRIDGE_MAILBOX_STATUS_IRQ_PENDING,
	CARTRIDGE_MAILBOX_STATUS_OFFSET,
	CARTRIDGE_STATUS_PRESENT,
} from '../../machine/ts/spec/bmsx/cartridge';
import type { CartridgeCardMedia } from '../../machine/ts/machine/devices/cartridge/contracts';
import { DmaController } from '../../machine/ts/machine/devices/dma/controller';
import { IrqController } from '../../machine/ts/machine/devices/irq/controller';
import {
	CART_MMIO_BASE,
	CART_RAM_BASE,
	CART_ROM_BASE,
} from '../../machine/ts/spec/bmsx/memory_map';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { DeviceScheduler } from '../../machine/ts/machine/scheduler/device';

const MAILBOX_DATA_ADDRESS = CART_MMIO_BASE + CARTRIDGE_MAILBOX_DATA_OFFSET;
const MAILBOX_CONTROL_ADDRESS = CART_MMIO_BASE + CARTRIDGE_MAILBOX_CONTROL_OFFSET;
const MAILBOX_STATUS_ADDRESS = CART_MMIO_BASE + CARTRIDGE_MAILBOX_STATUS_OFFSET;
const MAILBOX_IRQ_ACK_ADDRESS = CART_MMIO_BASE + CARTRIDGE_MAILBOX_IRQ_ACK_OFFSET;

type CartridgeHarness = {
	memory: Memory;
	cpu: CPU;
	dma: DmaController;
	irq: IrqController;
	scheduler: DeviceScheduler;
};

function createHarness(cartridge: CartridgeCardMedia | null): CartridgeHarness {
	const memory = new Memory({
		systemRom: new Uint8Array(0),
		cartridge,
	}, PSX_MACHINE_SPEC.ramBytes);
	const irq = new IrqController(memory);
	const cpu = new CPU(memory, irq, new ExecutionAddressSpace(memory));
	const scheduler = new DeviceScheduler(cpu);
	const dma = new DmaController(memory, cpu, irq, scheduler);
	memory.cartridgeController.connect(memory, irq, dma);
	irq.reset();
	dma.reset();
	memory.cartridgeController.reset();
	dma.setTiming(1, 0, 1, 1, 0, scheduler.nowCycles);
	return { memory, cpu, dma, irq, scheduler };
}

function card(
	romWords: readonly number[],
	ramByteCount: number | null = null,
	mailboxPresent = false,
): CartridgeCardMedia {
	const rom = new Uint8Array(romWords.length * 4);
	for (let index = 0; index < romWords.length; index += 1) {
		writeLE32(rom, index * 4, romWords[index]!);
	}
	return { rom, ramByteCount, mailboxPresent };
}

test('the status register and CPU aperture expose the inserted card', () => {
	const inserted = card([0x11223344], 16);
	const { memory } = createHarness(inserted);

	assert.equal(memory.readMappedU32LE(CART_ROM_BASE), 0x11223344);
	assert.equal(memory.readMappedU32LE(IO_CART_STATUS), CARTRIDGE_STATUS_PRESENT);
	memory.writeMappedU32LE(IO_CART_STATUS, 0);
	assert.equal(memory.readMappedU32LE(IO_CART_STATUS), CARTRIDGE_STATUS_PRESENT, 'status is read-only');
	const view = { bytes: new Uint8Array(0), byteOffset: 0, byteLength: 0 };
	assert.equal(memory.bindMappedReadView(CART_ROM_BASE, 4, view), true);
	assert.deepEqual(view.bytes.subarray(view.byteOffset, view.byteOffset + view.byteLength), inserted.rom);

	assert.equal(createHarness(null).memory.readMappedU32LE(IO_CART_STATUS), 0);
});

test('the byte-count registers expose the fitted storage', () => {
	const rom = new Uint8Array(7);
	const { memory } = createHarness({ rom, ramByteCount: null, mailboxPresent: false });
	assert.equal(memory.readMappedWord(IO_CART_ROM_BYTE_COUNT), rom.byteLength);
	assert.equal(memory.readMappedWord(IO_CART_RAM_BYTE_COUNT), 0);
	const replacement = new Uint8Array(3);
	memory.cartridgeController.installRom(replacement);
	assert.equal(memory.readMappedWord(IO_CART_ROM_BYTE_COUNT), replacement.byteLength);
	memory.writeMappedWord(IO_CART_ROM_BYTE_COUNT, 123);
	memory.writeMappedWord(IO_CART_RAM_BYTE_COUNT, 123);
	assert.equal(memory.readMappedWord(IO_CART_ROM_BYTE_COUNT), replacement.byteLength);
	assert.equal(memory.readMappedWord(IO_CART_RAM_BYTE_COUNT), 0);

	const dataOnly = createHarness({ rom: null, ramByteCount: 257, mailboxPresent: true }).memory;
	assert.equal(dataOnly.readMappedWord(IO_CART_ROM_BYTE_COUNT), 0);
	assert.equal(dataOnly.readMappedWord(IO_CART_RAM_BYTE_COUNT), 257);

	const empty = createHarness(null).memory;
	assert.equal(empty.readMappedWord(IO_CART_ROM_BYTE_COUNT), 0);
	assert.equal(empty.readMappedWord(IO_CART_RAM_BYTE_COUNT), 0);
});

test('an empty socket remains absent state and faults on the aperture', () => {
	const { memory } = createHarness(null);
	for (const address of [CART_ROM_BASE, CART_RAM_BASE, CART_MMIO_BASE]) {
		memory.clearBusFault();
		assert.equal(memory.readMappedU32LE(address), 0);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ADDR), address);
		memory.clearBusFault();
		memory.writeMappedU32LE(address, 0xffffffff);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_CODE), BUS_FAULT_UNMAPPED);
		assert.equal(memory.readIoU32(IO_SYS_BUS_FAULT_ADDR), address);
	}
	assert.equal(memory.cartridgeController.captureState().card, null);
});

test('cartridge RAM and mailbox state survive restore; reset clears only the mailbox', () => {
	const { memory } = createHarness({ rom: null, ramByteCount: 16, mailboxPresent: true });

	memory.writeMappedU32LE(CART_RAM_BASE, 0x55556666);
	memory.writeMappedU32LE(MAILBOX_DATA_ADDRESS, 0x77778888);
	memory.writeMappedU32LE(MAILBOX_CONTROL_ADDRESS, 0x80000003);
	assert.equal(memory.readMappedU32LE(MAILBOX_CONTROL_ADDRESS), 0x80000002);
	assert.equal(memory.readMappedU32LE(MAILBOX_STATUS_ADDRESS), CARTRIDGE_MAILBOX_STATUS_IRQ_PENDING);
	assert.notEqual(memory.readMappedU32LE(IO_IRQ_FLAGS) & IRQ_CARTRIDGE, 0);
	const saved = memory.cartridgeController.captureState();

	memory.writeMappedU32LE(CART_RAM_BASE, 0);
	memory.writeMappedU32LE(MAILBOX_DATA_ADDRESS, 0);
	memory.writeMappedU32LE(MAILBOX_IRQ_ACK_ADDRESS, 1);
	memory.cartridgeController.restoreState(saved);

	assert.equal(memory.readMappedU32LE(CART_RAM_BASE), 0x55556666);
	assert.equal(memory.readMappedU32LE(MAILBOX_DATA_ADDRESS), 0x77778888);
	assert.equal(memory.readMappedU32LE(MAILBOX_STATUS_ADDRESS), CARTRIDGE_MAILBOX_STATUS_IRQ_PENDING);

	memory.cartridgeController.reset();
	assert.equal(memory.readMappedU32LE(CART_RAM_BASE), 0x55556666);
	assert.equal(memory.readMappedU32LE(MAILBOX_DATA_ADDRESS), 0);
	assert.equal(memory.readMappedU32LE(MAILBOX_STATUS_ADDRESS), 0);
});

test('mailbox IRQ raises once per cartridge source-latch edge', () => {
	const { memory } = createHarness({ rom: null, ramByteCount: null, mailboxPresent: true });

	memory.writeMappedU32LE(MAILBOX_CONTROL_ADDRESS, CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER);
	assert.notEqual(memory.readMappedU32LE(IO_IRQ_FLAGS) & IRQ_CARTRIDGE, 0);
	assert.equal(memory.readMappedU32LE(MAILBOX_STATUS_ADDRESS), CARTRIDGE_MAILBOX_STATUS_IRQ_PENDING);

	memory.writeMappedU32LE(IO_IRQ_ACK, IRQ_CARTRIDGE);
	assert.equal(memory.readMappedU32LE(IO_IRQ_FLAGS) & IRQ_CARTRIDGE, 0);
	memory.writeMappedU32LE(MAILBOX_CONTROL_ADDRESS, CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER);
	assert.equal(
		memory.readMappedU32LE(IO_IRQ_FLAGS) & IRQ_CARTRIDGE,
		0,
		'central IRQ acknowledgement does not clear the cartridge source latch',
	);

	memory.writeMappedU32LE(MAILBOX_IRQ_ACK_ADDRESS, 1);
	assert.equal(memory.readMappedU32LE(MAILBOX_STATUS_ADDRESS), 0);
	memory.writeMappedU32LE(MAILBOX_CONTROL_ADDRESS, CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER);
	assert.notEqual(memory.readMappedU32LE(IO_IRQ_FLAGS) & IRQ_CARTRIDGE, 0);
});

test('DMA copies card ROM into card RAM on the shared external bus', () => {
	const { memory, dma, scheduler } = createHarness(card([0xa1a2a3a4, 0xb1b2b3b4], 16, true));

	memory.writeMappedU32LE(IO_DMA0_READ_ADDR, CART_ROM_BASE);
	memory.writeMappedU32LE(IO_DMA0_WRITE_ADDR, CART_RAM_BASE);
	memory.writeMappedU32LE(IO_DMA0_TRANSFER_COUNT, 2);
	memory.writeMappedU32LE(IO_DMA0_CONTROL, DMA_ROUTE_COPY);
	memory.writeMappedU32LE(IO_DMA0_TRIGGER, DMA_TRIGGER_START);
	const deadline = scheduler.nextDeadline();
	assert.equal(deadline, 4);
	scheduler.advanceTo(deadline);
	dma.onService(deadline);

	assert.equal(memory.readMappedU32LE(CART_RAM_BASE), 0xa1a2a3a4);
	assert.equal(memory.readMappedU32LE(CART_RAM_BASE + 4), 0xb1b2b3b4);
});
