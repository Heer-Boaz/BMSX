import { DmaEndpoint } from '../dma/endpoints';
import {
	IO_CART_FAULT,
	IO_CART_FAULT_ADDRESS,
	IO_CART_STATUS,
	IO_CART_ROM_BYTE_COUNT,
	IO_CART_RAM_BYTE_COUNT,
	IRQ_CARTRIDGE,
} from '../../../spec/bmsx/io';
import type {
	MappedPageBinding,
	MappedPageInvalidator,
	Memory,
} from '../../memory/memory';
import type { DmaController } from '../dma/controller';
import type { IrqController } from '../irq/controller';
import {
	CARTRIDGE_DMA_BURST_WORD_CAPACITY,
	CARTRIDGE_FAULT_NONE,
	CARTRIDGE_STATUS_PRESENT,
} from '../../../spec/bmsx/cartridge';
import {
	type CartridgeByteView,
	type CartridgeCardMedia,
	type CartridgeControllerState,
} from './contracts';
import { CartridgeCard } from './card';
import { mappedPageDomainKey } from '../../memory/mapped_page';
import type { RomStorage } from '../../memory/rom_storage';
import {
	CARTRIDGE_CARD_DREQ_READ,
	CARTRIDGE_CARD_DREQ_WRITE,
	CARTRIDGE_CARD_EFFECT_DREQ_CHANGED,
	CARTRIDGE_CARD_EFFECT_IRQ_EDGE,
} from './signals';

const CARTRIDGE_MAPPED_KEY_OFFSET = mappedPageDomainKey(1);

export class CartridgeController {
	private readonly card: CartridgeCard | null;
	private irq!: IrqController;
	private dma!: DmaController;
	// Latched by reset's image validation (CARTRIDGE_FAULT_*).
	private imageFault = CARTRIDGE_FAULT_NONE;
	private imageFaultAddress = 0;

	public constructor(media: CartridgeCardMedia | null) {
		this.card = media === null ? null : new CartridgeCard(media, CARTRIDGE_MAPPED_KEY_OFFSET);
	}

	public connect(memory: Memory, irq: IrqController, dma: DmaController): void {
		this.irq = irq;
		this.dma = dma;
		memory.mapIoRead(IO_CART_STATUS, this, CartridgeController.readStatusThunk);
		memory.mapIoRead(IO_CART_ROM_BYTE_COUNT, this, CartridgeController.readRomByteCountThunk);
		memory.mapIoRead(IO_CART_RAM_BYTE_COUNT, this, CartridgeController.readRamByteCountThunk);
		memory.mapIoRead(IO_CART_FAULT, this, CartridgeController.readImageFaultThunk);
		memory.mapIoRead(IO_CART_FAULT_ADDRESS, this, CartridgeController.readImageFaultAddressThunk);
	}

	/** Reset's verdict on the inserted cart's execution image. */
	public latchImageFault(fault: number, address: number): void {
		this.imageFault = fault;
		this.imageFaultAddress = address;
	}

	public installRom(rom: Uint8Array): void {
		this.card!.installRom(rom);
	}

	public romStorage(): RomStorage | null {
		return this.card === null ? null : this.card.romStorage();
	}

	public attachMappedPageInvalidator(invalidator: MappedPageInvalidator): void {
		if (this.card !== null) this.card.attachMappedPageInvalidator(invalidator);
	}

	public clearMappedPageWriteWatches(): void {
		if (this.card !== null) this.card.clearMappedPageWriteWatches();
	}

	public bindMappedPage(address: number, out: MappedPageBinding): void {
		if (this.card !== null) {
			this.card.bindMappedPage(address, out);
			return;
		}
		out.key = address + CARTRIDGE_MAPPED_KEY_OFFSET;
		out.cacheable = false;
		out.readBytes = null;
		out.readByteOffset = 0;
		out.writeWatches = null;
		out.writeWatchIndex = 0;
	}

	public ramByteCount(): number {
		return this.card === null ? 0 : this.card.ramByteCount();
	}

	public reset(): void {
		if (this.card !== null) this.card.reset();
		this.imageFault = CARTRIDGE_FAULT_NONE;
		this.imageFaultAddress = 0;
		this.publishDreqLines();
	}

	public captureState(storage?: CartridgeControllerState): CartridgeControllerState {
		return {
			card: this.card === null ? null : this.card.captureState(storage === undefined ? undefined : storage.card!),
			imageFault: this.imageFault,
			imageFaultAddress: this.imageFaultAddress,
		};
	}

	public restoreState(state: CartridgeControllerState): void {
		if ((this.card === null) !== (state.card === null)) {
			throw new Error('Cartridge state does not match the occupied physical socket.');
		}
		if (this.card !== null) this.card.restoreState(state.card!);
		this.imageFault = state.imageFault;
		this.imageFaultAddress = state.imageFaultAddress;
		this.publishDreqLines();
	}

	public readU8(address: number): number | null {
		return this.card === null ? null : this.card.readU8(address);
	}

	public readU16(address: number): number | null {
		return this.card === null ? null : this.card.readU16(address);
	}

	public readU32(address: number): number | null {
		return this.card === null ? null : this.card.readU32(address);
	}

	public writeU8(address: number, value: number): boolean {
		return this.card !== null && this.card.writeU8(address, value);
	}

	public writeU16(address: number, value: number): boolean {
		return this.card !== null && this.card.writeU16(address, value);
	}

	public writeU32(address: number, value: number): boolean {
		const card = this.card;
		if (card === null) return false;
		const effects = card.writeU32(address, value);
		if (effects === null) return false;
		if ((effects & CARTRIDGE_CARD_EFFECT_IRQ_EDGE) !== 0) this.irq.raise(IRQ_CARTRIDGE);
		if ((effects & CARTRIDGE_CARD_EFFECT_DREQ_CHANGED) !== 0) this.publishDreqLines();
		return true;
	}

	public isReadableRange(address: number, length: number): boolean {
		return this.card !== null && this.card.isReadableRange(address, length);
	}

	public bindRomByteView(address: number, length: number, out: CartridgeByteView): boolean {
		return this.card !== null && this.card.bindRomByteView(address, length, out);
	}

	public bindMappedReadView(address: number, length: number, out: CartridgeByteView): boolean {
		return this.card !== null && this.card.bindMappedReadView(address, length, out);
	}

	private publishDreqLines(): void {
		const lines = this.card === null ? 0 : this.card.dreqLines();
		const write = (lines & CARTRIDGE_CARD_DREQ_WRITE) !== 0 ? CARTRIDGE_DMA_BURST_WORD_CAPACITY : 0;
		const read = (lines & CARTRIDGE_CARD_DREQ_READ) !== 0 ? CARTRIDGE_DMA_BURST_WORD_CAPACITY : 0;
		this.dma.setEndpointRequests(DmaEndpoint.CartridgeWrite, write, DmaEndpoint.CartridgeRead, read);
	}

	private static readRomByteCountThunk(context: CartridgeController): number {
		const rom = context.romStorage();
		return rom === null ? 0 : rom.bytes.byteLength;
	}

	private static readRamByteCountThunk(context: CartridgeController): number {
		return context.ramByteCount();
	}

	private static readStatusThunk(context: CartridgeController): number {
		return context.card === null ? 0 : CARTRIDGE_STATUS_PRESENT;
	}

	private static readImageFaultThunk(context: CartridgeController): number {
		return context.imageFault;
	}

	private static readImageFaultAddressThunk(context: CartridgeController): number {
		return context.imageFaultAddress;
	}
}
