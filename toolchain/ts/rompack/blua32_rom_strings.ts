import { writeByteString } from '../../../machine/ts/common/byte_string';
import { readLE32, writeLE32 } from '../../../machine/ts/common/endian';
import { hashText } from '../../../machine/ts/common/hash';
import { nextPowerOfTwo } from '../../../machine/ts/machine/common/numeric';
import {
	BLUA32_STRING_HASH_OFFSET,
	BLUA32_STRING_LENGTH_OFFSET,
	BLUA32_STRING_NEXT_OFFSET,
	BLUA32_STRING_RECORD_ALIGNMENT,
	BLUA32_STRING_RECORD_HEADER_SIZE,
	BLUA32_STRING_RECORD_KIND,
	BLUA32_STRING_RECORD_ROM_FLAG,
} from '../../../machine/ts/spec/blua32/image_format';
import { MACHINE_STRING_TEXTS, MachineString, machineString } from '../../../machine/ts/spec/blua32/machine_strings';
import { CART_ROM_BASE, RAM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { alignBlua32ImageOffset, type Blua32ImageBase, type Blua32ImageLayout } from './blua32_image';

/**
 * String identity is decided here: a text is the String its base already has
 * (the BIOS for a cart, the running machine for a Hot Resume revision), else a
 * record of the image's own directory. Live values carry installed addresses,
 * so a revision keeps its previous records where they are and appends new
 * ones, even if the edit removed all uses of an old literal. A system image
 * holds the machine strings at their spec places.
 */
export class Blua32RomStringLayout {
	private readonly own = new Map<string, number>();
	private readonly external = new Map<string, number>();
	private firstInstalledAddress = Infinity;
	public endAddress: number;

	public constructor(
		firstFreeAddress: number,
		previous: Blua32ImageLayout | undefined,
		private readonly base: Blua32ImageBase,
		machineStrings: boolean,
	) {
		this.endAddress = alignBlua32ImageOffset(firstFreeAddress, 0, BLUA32_STRING_RECORD_ALIGNMENT);
		if (machineStrings) {
			for (let name = 0; name < MachineString.Count; ++name) this.own.set(MACHINE_STRING_TEXTS[name], machineString(name));
		}
		if (previous !== undefined) {
			for (const [address, value] of previous.strings) {
				if (this.own.get(value) === address) continue;
				// A boot link against a rebuilt BIOS: the BIOS owns this text now.
				const id = base.findString(value);
				if (id !== undefined && id !== address) continue;
				if (address < firstFreeAddress) {
					throw new Error('Hot Resume cannot move installed String records. Rebuild and boot the ROM.');
				}
				this.own.set(value, address);
				this.firstInstalledAddress = Math.min(this.firstInstalledAddress, address);
				this.endAddress = Math.max(this.endAddress, alignBlua32ImageOffset(address + BLUA32_STRING_RECORD_HEADER_SIZE + value.length, 0, BLUA32_STRING_RECORD_ALIGNMENT));
			}
		}
	}

	// Keep a cartridge's original table placement when the table still fits.
	// A revision that outgrows this space relocates the table, not live Strings.
	public reservePrefix(endAddress: number): boolean {
		if (endAddress > this.firstInstalledAddress) return false;
		this.endAddress = Math.max(this.endAddress,
			alignBlua32ImageOffset(endAddress, 0, BLUA32_STRING_RECORD_ALIGNMENT));
		return true;
	}

	public add(value: string): void {
		if (this.own.has(value) || this.external.has(value)) return;
		const id = this.base.findString(value);
		if (id !== undefined) {
			this.external.set(value, id);
			return;
		}
		this.own.set(value, this.endAddress);
		this.endAddress = alignBlua32ImageOffset(this.endAddress + BLUA32_STRING_RECORD_HEADER_SIZE + value.length, 0, BLUA32_STRING_RECORD_ALIGNMENT);
	}

	public addressOf(value: string): number { return this.own.get(value) ?? this.external.get(value)!; }
	public bucketCount(): number { return nextPowerOfTwo(Math.max(1, this.own.size)); }

	/** The RAM Strings the image uses, sorted. */
	public ramStrings(): number[] {
		const ids: number[] = [];
		for (const id of this.external.values()) if (id >= RAM_BASE && id < CART_ROM_BASE) ids.push(id);
		return ids.sort((a, b) => a - b);
	}

	/** The image's own records, by text. */
	public ownStrings(): ReadonlyMap<string, number> { return this.own; }

	// Records are linked in address order, so each chain runs toward lower addresses.
	public write(bytes: Uint8Array, base: number, bucketOffset: number, bucketCount: number): void {
		const records = Array.from(this.own).sort((a, b) => a[1] - b[1]);
		for (const [value, address] of records) {
			const record = address - base;
			const hash = hashText(value);
			const bucket = bucketOffset + 4 * (hash & (bucketCount - 1));
			writeLE32(bytes, record, BLUA32_STRING_RECORD_KIND | BLUA32_STRING_RECORD_ROM_FLAG);
			writeLE32(bytes, record + BLUA32_STRING_HASH_OFFSET, hash);
			writeLE32(bytes, record + BLUA32_STRING_LENGTH_OFFSET, value.length);
			writeLE32(bytes, record + BLUA32_STRING_NEXT_OFFSET, readLE32(bytes, bucket));
			writeByteString(bytes, record + BLUA32_STRING_RECORD_HEADER_SIZE, value);
			writeLE32(bytes, bucket, address);
		}
	}
}
