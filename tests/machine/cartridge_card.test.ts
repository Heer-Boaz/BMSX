import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CartridgeCard } from '../../machine/ts/machine/devices/cartridge/card';
import type { CartridgeCardMedia } from '../../machine/ts/machine/devices/cartridge/contracts';
import {
	CARTRIDGE_CARD_DREQ_READ,
	CARTRIDGE_CARD_EFFECT_DREQ_CHANGED,
	CARTRIDGE_CARD_EFFECT_IRQ_EDGE,
} from '../../machine/ts/machine/devices/cartridge/signals';
import {
	CARTRIDGE_MAILBOX_CONTROL_DREQ_READ,
	CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER,
	CARTRIDGE_MAILBOX_CONTROL_OFFSET,
	CARTRIDGE_MAILBOX_DATA_OFFSET,
	CARTRIDGE_MAILBOX_IRQ_ACK_OFFSET,
	CARTRIDGE_MAILBOX_STATUS_IRQ_PENDING,
	CARTRIDGE_MAILBOX_STATUS_OFFSET,
} from '../../machine/ts/spec/bmsx/cartridge';
import {
	CART_MMIO_BASE,
	CART_RAM_BASE,
	CART_ROM_BASE,
} from '../../machine/ts/spec/bmsx/memory_map';

// The card's ROM lies in this window of the guest buffer.
const romWindow = () => new Uint8Array(64);

function media(rom: Uint8Array): CartridgeCardMedia {
	return {
		rom,
		ramByteCount: 2048,
		mailboxPresent: true,
	};
}

test('cartridge mailbox owns raw registers, edge latch, request lines, and state', () => {
	const card = new CartridgeCard(media(new Uint8Array(0)), romWindow());
	const controlAddress = CART_MMIO_BASE + CARTRIDGE_MAILBOX_CONTROL_OFFSET;
	const statusAddress = CART_MMIO_BASE + CARTRIDGE_MAILBOX_STATUS_OFFSET;

	card.writeU32(CART_MMIO_BASE + CARTRIDGE_MAILBOX_DATA_OFFSET, 0x11223344);
	assert.equal(
		card.writeU32(
			controlAddress,
			0x80000000 | CARTRIDGE_MAILBOX_CONTROL_DREQ_READ | CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER,
		),
		CARTRIDGE_CARD_EFFECT_DREQ_CHANGED | CARTRIDGE_CARD_EFFECT_IRQ_EDGE,
	);
	assert.equal(
		card.readU32(controlAddress),
		(0x80000000 | CARTRIDGE_MAILBOX_CONTROL_DREQ_READ) >>> 0,
	);
	assert.equal(card.readU32(statusAddress), CARTRIDGE_MAILBOX_STATUS_IRQ_PENDING);
	assert.equal(card.dreqLines(), CARTRIDGE_CARD_DREQ_READ);
	assert.equal(
		card.writeU32(controlAddress, CARTRIDGE_MAILBOX_CONTROL_DREQ_READ | CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER),
		0,
	);

	card.writeU32(CART_MMIO_BASE + CARTRIDGE_MAILBOX_IRQ_ACK_OFFSET, 1);
	assert.equal(card.readU32(statusAddress), 0);
	assert.equal(
		card.writeU32(controlAddress, CARTRIDGE_MAILBOX_CONTROL_DREQ_READ | CARTRIDGE_MAILBOX_CONTROL_IRQ_TRIGGER),
		CARTRIDGE_CARD_EFFECT_IRQ_EDGE,
	);

	card.writeU32(CART_RAM_BASE, 0xdeadbeef);
	card.reset();
	assert.equal(card.readU32(CART_RAM_BASE), 0xdeadbeef);
	assert.equal(card.readU32(CART_MMIO_BASE + CARTRIDGE_MAILBOX_DATA_OFFSET), 0);
	assert.equal(card.dreqLines(), 0);
});

test('ROM-only cartridge state contains no synthetic devices', () => {
	const card = new CartridgeCard({
		rom: new Uint8Array(0),
		ramByteCount: null,
		mailboxPresent: false,
	}, romWindow());
	assert.deepEqual(card.captureState(), { ram: null, mailbox: null });
	assert.equal(card.readU32(CART_RAM_BASE), null);
	assert.equal(card.readU32(CART_MMIO_BASE), null);
});

test('complete card storage access is handled, but the missing tail is not', () => {
	const card = new CartridgeCard({
		rom: Uint8Array.of(1, 2, 3, 4, 5, 6, 7), ramByteCount: 7, mailboxPresent: false,
	}, romWindow());
	assert.equal(card.readU32(CART_ROM_BASE), 0x04030201);
	assert.equal(card.readU8(CART_ROM_BASE + 6), 7);
	assert.equal(card.readU8(CART_ROM_BASE + 7), null);
	assert.equal(card.readU16(CART_ROM_BASE + 6), null);
	assert.equal(card.readU32(CART_ROM_BASE + 4), null);
	assert.equal(card.writeU32(CART_ROM_BASE, 0xffffffff), 0);
	assert.equal(card.readU32(CART_ROM_BASE), 0x04030201);
	assert.equal(card.writeU8(CART_ROM_BASE + 7, 0), false);
	assert.equal(card.writeU16(CART_ROM_BASE + 6, 0), false);
	assert.equal(card.writeU32(CART_ROM_BASE + 4, 0), null);
	assert.equal(card.writeU8(CART_RAM_BASE + 6, 0x67), true);
	assert.equal(card.writeU16(CART_RAM_BASE + 6, 0), false);
	assert.equal(card.writeU32(CART_RAM_BASE + 4, 0), null);
	assert.equal(card.readU8(CART_RAM_BASE + 6), 0x67);
	assert.equal(card.readU8(CART_RAM_BASE + 7), null);
	assert.equal(card.readU16(CART_RAM_BASE + 6), null);
	assert.equal(card.readU32(CART_RAM_BASE + 4), null);
	assert.equal(card.readU8(CART_MMIO_BASE), null);
	assert.equal(card.readU16(CART_MMIO_BASE), null);
	assert.equal(card.readU32(CART_MMIO_BASE), null);
	assert.equal(card.writeU8(CART_MMIO_BASE, 0), false);
	assert.equal(card.writeU16(CART_MMIO_BASE, 0), false);
	assert.equal(card.writeU32(CART_MMIO_BASE, 0), null);
	const fitted = new CartridgeCard({ rom: null, ramByteCount: null, mailboxPresent: true }, romWindow());
	assert.equal(fitted.readU32(CART_MMIO_BASE + 0x10), 0);
	assert.equal(fitted.writeU32(CART_MMIO_BASE + 0x10, 123), 0);
});

test('RAM-only cartridge leaves the ROM aperture unbacked', () => {
	const card = new CartridgeCard({
		rom: null,
		ramByteCount: 16,
		mailboxPresent: false,
	}, romWindow());
	const view = { bytes: new Uint8Array(0), byteOffset: 0, byteLength: 0 };
	assert.equal(card.readU32(CART_ROM_BASE), null);
	assert.equal(card.bindRomByteView(CART_ROM_BASE, 4, view), false);
	assert.equal(card.readU32(CART_RAM_BASE), 0);
});
