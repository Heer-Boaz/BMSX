import { readLE32, writeLE32 } from '../common/endian';
import { CART_READ_QUALIFIER, CART_ROM_BASE, SYSTEM_ROM_SIZE } from '../spec/bmsx/memory_map';
import { SYSTEM_EXECUTION_DOMAIN_ID, type ExecutionDomainId } from '../spec/blua32/execution_domain';
import { BMSX_ROM_HEADER_BLUA32_IMAGE_OFFSET, BMSX_ROM_HEADER_BLUA32_IMAGE_BYTE_COUNT_OFFSET } from '../spec/bmsx/rom_header';
import {
	Blua32ConstantTag, BLUA32_IMAGE_HEADER_SIZE, BLUA32_IMAGE_MAGIC, BLUA32_IMAGE_MAGIC_OFFSET, BLUA32_IMAGE_BYTE_COUNT_OFFSET,
	BLUA32_IMAGE_TYPE_DIRECTORY_ADDRESS_OFFSET, BLUA32_IMAGE_TYPE_COUNT_OFFSET,
	BLUA32_IMAGE_SIGNATURE_DIRECTORY_ADDRESS_OFFSET, BLUA32_IMAGE_SIGNATURE_COUNT_OFFSET,
	BLUA32_IMAGE_CONTRACT_MANIFEST_ADDRESS_OFFSET, BLUA32_IMAGE_CONTRACT_MANIFEST_BYTE_COUNT_OFFSET,
	BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET, BLUA32_IMAGE_CONSTANT_COUNT_OFFSET,
	BLUA32_CONSTANT_RECORD_SIZE, BLUA32_CONSTANT_TAG_OFFSET, BLUA32_CONSTANT_PAYLOAD_OFFSET,
} from '../spec/blua32/image_format';
import { BLUA32_TYPE_DESCRIPTOR_SIZE, BLUA32_TYPE_FIELD_SIZE, BLUA32_TYPE_REF_SIZE, BLUA32_TYPE_NULLABLE,
	Blua32TypeRefKind as Kind } from '../spec/blua32/type_format';

/** Offset/value pairs for the current format's immutable address words only. */
function relocations(bytes: Uint8Array, imageAddress: number, domain: ExecutionDomainId): number[] {
	if (bytes.length < BLUA32_IMAGE_HEADER_SIZE || readLE32(bytes, BLUA32_IMAGE_MAGIC_OFFSET) !== BLUA32_IMAGE_MAGIC
		|| readLE32(bytes, BLUA32_IMAGE_BYTE_COUNT_OFFSET) !== bytes.length)
		throw new Error('BLua32 type relocation requires a complete current image.');
	if (domain === SYSTEM_EXECUTION_DOMAIN_ID) return [];
	if (imageAddress < CART_ROM_BASE) throw new Error('Cartridge type relocation requires a cartridge image address.');
	if (readLE32(bytes, BLUA32_IMAGE_SIGNATURE_COUNT_OFFSET) !== 0 || readLE32(bytes, BLUA32_IMAGE_SIGNATURE_DIRECTORY_ADDRESS_OFFSET) !== 0)
		throw new Error('Signature relocation is not active in R1.');
	const result: number[] = [];
	const at = (pointer: number, count: number, alignment = 4): number => {
		const address = pointer & 0x3fffffff, offset = address - imageAddress;
		if ((pointer & CART_READ_QUALIFIER) === 0 || (address & (alignment - 1)) !== 0
			|| offset < 0 || count < 0 || count > bytes.length - offset)
			throw new Error('BLua32 type relocation leaves its owning image.');
		return offset;
	};
	const patch = (offset: number, count = 0, alignment = 4): number => {
		const pointer = readLE32(bytes, offset);
		at(pointer, count, alignment);
		const relocated = ((pointer & 0x3fffffff) | CART_READ_QUALIFIER | (domain === 1 ? 0x80000000 : 0)) >>> 0;
		if (relocated !== pointer) result.push(offset, relocated);
		return pointer;
	};
	const table = (word: number, count: number, stride: number): number => {
		if (count === 0) {
			if (readLE32(bytes, word) !== 0) throw new Error('Empty BLua32 type table has an address.');
			return 0;
		}
		return at(patch(word, count * stride), count * stride);
	};
	const manifestBytes = readLE32(bytes, BLUA32_IMAGE_CONTRACT_MANIFEST_BYTE_COUNT_OFFSET);
	if (manifestBytes < 4) throw new Error('BLua32 image has no complete contract manifest.');
	patch(BLUA32_IMAGE_CONTRACT_MANIFEST_ADDRESS_OFFSET, manifestBytes);
	const count = readLE32(bytes, BLUA32_IMAGE_TYPE_COUNT_OFFSET);
	const directory = table(BLUA32_IMAGE_TYPE_DIRECTORY_ADDRESS_OFFSET, count, 4);
	const typeRef = (word: number): void => {
		const ref = at(patch(word, BLUA32_TYPE_REF_SIZE), BLUA32_TYPE_REF_SIZE);
		const kind = readLE32(bytes, ref) & ~BLUA32_TYPE_NULLABLE, detail = readLE32(bytes, ref + 4);
		if (kind === Kind.Record || kind === Kind.Array || kind === Kind.Struct) {
			if (detail === 0 || (detail & 7) !== 0) throw new Error('Invalid nominal TypeRef during relocation.');
			if (detail >= SYSTEM_ROM_SIZE) patch(ref + 4, BLUA32_TYPE_DESCRIPTOR_SIZE, 8);
		} else if (detail !== 0) throw new Error('Primitive TypeRef has an address.');
	};
	for (let i = 0; i < count; ++i) {
		const descriptor = at(patch(directory + i * 4, BLUA32_TYPE_DESCRIPTOR_SIZE, 8), BLUA32_TYPE_DESCRIPTOR_SIZE, 8);
		const kind = readLE32(bytes, descriptor);
		if (kind !== 1 && kind !== 2 && kind !== 5) throw new Error('Unsupported managed descriptor during relocation.');
		table(descriptor + 20, readLE32(bytes, descriptor + 16), 8);
		patch(descriptor + 24, 16, 8);
		const fieldCount = readLE32(bytes, descriptor + 28);
		const fields = table(descriptor + 32, fieldCount, BLUA32_TYPE_FIELD_SIZE);
		if (kind === 2) {
			if (fieldCount !== 0) throw new Error('BLua32 array descriptor has fields.');
			typeRef(descriptor + 36);
		} else if (readLE32(bytes, descriptor + 36) !== 0) throw new Error('Non-array BLua32 descriptor has element metadata.');
		if (readLE32(bytes, descriptor + 40) !== 0 || readLE32(bytes, descriptor + 44) !== 0)
			throw new Error('Unsupported managed descriptor metadata.');
		for (let field = 0; field < fieldCount; ++field) {
			const record = fields + field * BLUA32_TYPE_FIELD_SIZE;
			patch(record, 16, 8);
			typeRef(record + 4);
		}
	}
	const constantAddress = readLE32(bytes, BLUA32_IMAGE_CONSTANT_TABLE_ADDRESS_OFFSET);
	const constantCount = readLE32(bytes, BLUA32_IMAGE_CONSTANT_COUNT_OFFSET), constantOffset = constantAddress - imageAddress;
	if (constantOffset < 0 || constantCount * BLUA32_CONSTANT_RECORD_SIZE > bytes.length - constantOffset)
		throw new Error('BLua32 constant table is outside its image.');
	for (let i = 0; i < constantCount; ++i) {
		const record = constantOffset + i * BLUA32_CONSTANT_RECORD_SIZE;
		if (readLE32(bytes, record + BLUA32_CONSTANT_TAG_OFFSET) !== Blua32ConstantTag.TypeDescriptor) continue;
		const pointer = readLE32(bytes, record + BLUA32_CONSTANT_PAYLOAD_OFFSET);
		if (pointer === 0 || (pointer & 7) !== 0) throw new Error('Invalid TypeId constant during relocation.');
		if (pointer >= SYSTEM_ROM_SIZE) patch(record + BLUA32_CONSTANT_PAYLOAD_OFFSET, BLUA32_TYPE_DESCRIPTOR_SIZE, 8);
	}
	return result;
}

export function relocateBlua32ImageTypeReferences(bytes: Uint8Array, imageAddress: number, domain: ExecutionDomainId): Uint8Array {
	const patches = relocations(bytes, imageAddress, domain);
	if (patches.length === 0) return bytes;
	const result = bytes.slice();
	for (let i = 0; i < patches.length; i += 2) writeLE32(result, patches[i], patches[i + 1]);
	return result;
}

/** One copy only when the mounted socket changes actual immutable image words. */
export function relocateBlua32RomTypeReferences(rom: Uint8Array, domain: ExecutionDomainId): Uint8Array {
	const offset = readLE32(rom, BMSX_ROM_HEADER_BLUA32_IMAGE_OFFSET);
	const count = readLE32(rom, BMSX_ROM_HEADER_BLUA32_IMAGE_BYTE_COUNT_OFFSET);
	if (offset === 0 && count === 0) return rom;
	if (offset === 0 || count < BLUA32_IMAGE_HEADER_SIZE || offset > rom.length - count)
		throw new Error('BLua32 ROM image extent is invalid.');
	const imageAddress = (domain === SYSTEM_EXECUTION_DOMAIN_ID ? 0 : CART_ROM_BASE) + offset;
	const patches = relocations(rom.subarray(offset, offset + count), imageAddress, domain);
	if (patches.length === 0) return rom;
	const result = rom.slice();
	for (let i = 0; i < patches.length; i += 2) writeLE32(result, offset + patches[i], patches[i + 1]);
	return result;
}
