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
import { alignBlua32ImageOffset, type Blua32ImageBase } from './blua32_image';

/**
 * String identity is decided here: a text is the String its base already has
 * (the BIOS for a cart), else a record of the image's own directory. A system
 * image holds the machine strings at their spec places.
 */
export class Blua32RomStringLayout {
	private readonly own = new Map<string, number>();
	private readonly external = new Map<string, number>();
	public endAddress: number;

	public constructor(
		firstFreeAddress: number,
		private readonly base: Blua32ImageBase,
		machineStrings: boolean,
	) {
		this.endAddress = alignBlua32ImageOffset(firstFreeAddress, 0, BLUA32_STRING_RECORD_ALIGNMENT);
		if (machineStrings) {
			for (let name = 0; name < MachineString.Count; ++name) this.own.set(MACHINE_STRING_TEXTS[name], machineString(name));
		}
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
