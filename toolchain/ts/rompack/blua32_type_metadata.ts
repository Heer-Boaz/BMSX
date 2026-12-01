import { textToByteString } from '../../../machine/ts/common/byte_string';
import { utf8FatalDecoder } from '../../../machine/ts/common/serializer/binencoder';
import { readLE32, writeLE32 } from '../../../machine/ts/common/endian';
import { CART_READ_QUALIFIER, CART_ROM_BASE, MAIN_RAM_SIZE, SYSTEM_ROM_SIZE } from '../../../machine/ts/spec/bmsx/memory_map';
import {
	BLUA32_STRING_LENGTH_OFFSET, BLUA32_STRING_RECORD_HEADER_SIZE, BLUA32_STRING_RECORD_KIND, BLUA32_STRING_RECORD_ROM_FLAG,
} from '../../../machine/ts/spec/blua32/image_format';
import {
	Blua32ManifestKind, Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE,
	BLUA32_TYPE_DESCRIPTOR_SIZE, BLUA32_TYPE_FIELD_SIZE, BLUA32_TYPE_REF_SIZE, BLUA32_TYPE_EDGE_SIZE,
} from '../../../machine/ts/spec/blua32/type_format';
import type { ProgramRecordType, ProgramTypeReference } from '../lua/compiler/record_types';
import type { LinkedProgramConstant } from '../lua/compiler/program';
import type { Blua32RomStringLayout } from './blua32_rom_strings';
import {
	blua32BytesEqual, blua32TypeClosure, decodeBlua32ContractManifest, encodeBlua32ContractManifest,
	encodeBlua32TypeContract, validateBlua32TypeLayouts, type Blua32ContractEntry,
} from './blua32_type_contracts';

const align = (value: number, alignment: number): number => Math.ceil(value / alignment) * alignment;

export type Blua32RecordTypeImport = {
	readonly type: ProgramRecordType;
	readonly address: number;
	readonly contractBytes: Uint8Array;
};
export type Blua32TypeField = {
	readonly name: string;
	readonly nameAddress: number;
	readonly typeRefAddress: number;
	readonly offset: number;
	readonly type: { readonly kind: number; readonly detail: number };
};
export type Blua32TypeDescriptor = {
	readonly address: number;
	readonly descriptorKind: 1 | 2 | 5;
	readonly bodyBytes: number;
	readonly alignment: number;
	readonly stride: number;
	readonly name: string;
	readonly nameAddress: number;
	readonly fieldTableAddress: number;
	readonly edgeTableAddress: number;
	readonly elementTypeRefAddress: number;
	readonly elementType?: { readonly kind: number; readonly detail: number };
	readonly fields: readonly Blua32TypeField[];
	readonly edges: readonly { readonly offset: number; readonly kind: number }[];
};
export type Blua32TypeImageHeader = {
	typeDirectoryAddress: number;
	typeCount: number;
	signatureDirectoryAddress: number;
	signatureCount: number;
	contractManifestAddress: number;
	contractManifestByteCount: number;
};
export type Blua32TypeMetadata = {
	readonly types: readonly Blua32TypeDescriptor[];
	readonly contractManifest: readonly Blua32ContractEntry[];
	/** Immutable ranges needed to retain a live TypeId, including name records. */
	readonly typeMetadataRanges: readonly { address: number; byteCount: number }[];
};
export type Blua32TypeMetadataPlan = {
	readonly endOffset: number;
	readonly header: Blua32TypeImageHeader;
	readonly addresses: ReadonlyMap<string, number>;
	write(bytes: Uint8Array, strings: Blua32RomStringLayout): void;
};

export function blua32MetadataAddress(address: number, imageAddress: number, socket: 0 | 1 = 0): number {
	return imageAddress < CART_ROM_BASE ? address : (address | CART_READ_QUALIFIER | (socket === 1 ? 0x80000000 : 0)) >>> 0;
}

/** Physical addresses are emitted once; the mount owner selects the socket. */
export function planBlua32TypeMetadata(
	types: readonly ProgramRecordType[], requestedImports: readonly ProgramRecordType[],
	imports: readonly Blua32RecordTypeImport[], imageAddress: number, firstOffset: number, socket: 0 | 1 = 0,
): Blua32TypeMetadataPlan {
	const system = imageAddress < CART_ROM_BASE;
	if (system && requestedImports.length !== 0) throw new Error('System type imports are not active in R1.');
	const importByName = new Map(imports.map(entry => [entry.type.name, entry]));
	const imported = requestedImports.map(type => {
		const entry = importByName.get(type.name);
		if (entry === undefined || !blua32BytesEqual(encodeBlua32TypeContract(type), entry.contractBytes))
			throw new Error('BLua32 imported type contract does not match its System owner.');
		return entry;
	});
	validateBlua32TypeLayouts([...types, ...imported.map(entry => entry.type)]);
	const expectedClosure = blua32TypeClosure(imports.map(entry => entry.type),
		imported.filter(entry => entry.type.exported).map(entry => entry.type.name));
	if (expectedClosure.length !== imported.length || expectedClosure.some(type => !requestedImports.some(entry => entry.name === type.name)))
		throw new Error('BLua32 imports are not the exact reachable public type closure.');
	const address = (offset: number) => blua32MetadataAddress(imageAddress + offset, imageAddress, socket);
	let offset = align(imageAddress + firstOffset, 8) - imageAddress;
	const descriptors = types.map(type => {
		const descriptor = offset; offset += BLUA32_TYPE_DESCRIPTOR_SIZE;
		return { type, descriptor, fields: 0, refs: 0, edges: 0, element: 0 };
	});
	const addresses = new Map<string, number>(imported.map(entry => [entry.type.name, entry.address]));
	for (const item of descriptors) addresses.set(item.type.name, address(item.descriptor));
	for (const item of descriptors) {
		if (item.type.fields.length !== 0) {
			item.fields = offset; offset += item.type.fields.length * BLUA32_TYPE_FIELD_SIZE;
			item.refs = offset; offset += item.type.fields.length * BLUA32_TYPE_REF_SIZE;
		}
		if (item.type.edges.length !== 0) { item.edges = offset; offset += item.type.edges.length * BLUA32_TYPE_EDGE_SIZE; }
		if (item.type.descriptorKind === 2) { item.element = offset; offset += BLUA32_TYPE_REF_SIZE; }
	}
	const directory = types.length === 0 ? 0 : offset;
	offset += types.length * 4;
	const entries: Blua32ContractEntry[] = [
		...types.filter(type => type.exported).map(type => ({ kind: Blua32ManifestKind.ExportType as const,
			name: type.name, ownerDomain: (system ? 0 : 1) as 0 | 1, contractBytes: encodeBlua32TypeContract(type) })),
		...imported.map(entry => ({ kind: Blua32ManifestKind.ImportType as const, name: entry.type.name,
			ownerDomain: 0 as const, contractBytes: entry.contractBytes })),
	];
	const manifest = encodeBlua32ContractManifest(entries), manifestOffset = offset;
	offset += manifest.length;
	const header: Blua32TypeImageHeader = {
		typeDirectoryAddress: directory === 0 ? 0 : address(directory), typeCount: types.length,
		signatureDirectoryAddress: 0, signatureCount: 0,
		contractManifestAddress: address(manifestOffset), contractManifestByteCount: manifest.length,
	};
	return { endOffset: offset, header, addresses, write(bytes, strings) {
		const stringAddress = (name: string) => blua32MetadataAddress(strings.addressOf(textToByteString(name)), imageAddress, socket);
		const writeRef = (offset: number, ref: ProgramTypeReference): void => {
			writeLE32(bytes, offset, ref.kind >>> 0);
			writeLE32(bytes, offset + 4, ref.name === '' ? 0 : addresses.get(ref.name)!);
		};
		for (let index = 0; index < descriptors.length; ++index) {
			const item = descriptors[index], type = item.type, at = item.descriptor;
			writeLE32(bytes, directory + index * 4, address(at));
			writeLE32(bytes, at, type.descriptorKind); writeLE32(bytes, at + 4, type.bodyBytes);
			writeLE32(bytes, at + 8, type.alignment); writeLE32(bytes, at + 12, type.stride);
			writeLE32(bytes, at + 16, type.edges.length); writeLE32(bytes, at + 20, item.edges === 0 ? 0 : address(item.edges));
			writeLE32(bytes, at + 24, stringAddress(type.name));
			writeLE32(bytes, at + 28, type.fields.length); writeLE32(bytes, at + 32, item.fields === 0 ? 0 : address(item.fields));
			if (item.element !== 0) { writeLE32(bytes, at + 36, address(item.element)); writeRef(item.element, type.elementType!); }
			for (let fieldIndex = 0; fieldIndex < type.fields.length; ++fieldIndex) {
				const field = type.fields[fieldIndex], record = item.fields + fieldIndex * BLUA32_TYPE_FIELD_SIZE;
				const ref = item.refs + fieldIndex * BLUA32_TYPE_REF_SIZE;
				writeLE32(bytes, record, stringAddress(field.name)); writeLE32(bytes, record + 4, address(ref));
				writeLE32(bytes, record + 8, field.offset); writeRef(ref, field.type);
			}
			for (let edge = 0; edge < type.edges.length; ++edge) {
				writeLE32(bytes, item.edges + edge * BLUA32_TYPE_EDGE_SIZE, type.edges[edge].offset);
				writeLE32(bytes, item.edges + edge * BLUA32_TYPE_EDGE_SIZE + 4, type.edges[edge].kind);
			}
		}
		bytes.set(manifest, manifestOffset);
	} };
}

export function readBlua32TypeMetadata(bytes: Uint8Array, imageAddress: number, header: Blua32TypeImageHeader): Blua32TypeMetadata {
	const system = imageAddress < CART_ROM_BASE;
	const qualifier = system ? 0 : (header.contractManifestAddress & 0xc0000000) >>> 0;
	if (!system && (qualifier & CART_READ_QUALIFIER) === 0) throw new Error('Cartridge type metadata is not bus-qualified.');
	const ranges: { address: number; byteCount: number }[] = [];
	const at = (address: number, count: number, alignment = 4, retain = true): number => {
		const raw = address & 0x3fffffff, offset = raw - imageAddress;
		if (((address & 0xc0000000) >>> 0) !== qualifier || address === 0 || (raw & (alignment - 1)) !== 0
			|| count < 0 || offset < 0 || count > bytes.length - offset)
			throw new Error('BLua32 type metadata is outside its owning image.');
		if (retain) ranges.push({ address, byteCount: count });
		return offset;
	};
	const table = (address: number, count: number, size: number): number => {
		if (count === 0) {
			if (address !== 0) throw new Error('Empty BLua32 type table has an address.');
			return 0;
		}
		return at(address, count * size);
	};
	const string = (address: number): string => {
		const offset = at(address, BLUA32_STRING_RECORD_HEADER_SIZE, 8, false);
		if (readLE32(bytes, offset) !== (BLUA32_STRING_RECORD_KIND | BLUA32_STRING_RECORD_ROM_FLAG))
			throw new Error('BLua32 type name is not an immutable String record.');
		const count = readLE32(bytes, offset + BLUA32_STRING_LENGTH_OFFSET);
		at(address, align(BLUA32_STRING_RECORD_HEADER_SIZE + count, 8), 8);
		const name = utf8FatalDecoder.decode(bytes.subarray(offset + BLUA32_STRING_RECORD_HEADER_SIZE, offset + BLUA32_STRING_RECORD_HEADER_SIZE + count));
		if (name.length === 0) throw new Error('BLua32 type or field name is empty.');
		return name;
	};
	if (header.signatureCount !== 0 || header.signatureDirectoryAddress !== 0)
		throw new Error('Signature directories are not active in R1.');
	if (header.contractManifestByteCount < 4) throw new Error('BLua32 image has no complete contract manifest.');
	const manifestOffset = at(header.contractManifestAddress, header.contractManifestByteCount, 4, false);
	const contractManifest = decodeBlua32ContractManifest(bytes.subarray(manifestOffset, manifestOffset + header.contractManifestByteCount));
	const directory = table(header.typeDirectoryAddress, header.typeCount, 4);
	const types: Blua32TypeDescriptor[] = [], names = new Set<string>(), addresses = new Set<number>();
	const typeRef = (address: number): { kind: number; detail: number } => {
		const ref = at(address, BLUA32_TYPE_REF_SIZE), kind = readLE32(bytes, ref), detail = readLE32(bytes, ref + 4);
		const baseKind = kind & ~BLUA32_TYPE_NULLABLE, nullable = (kind & BLUA32_TYPE_NULLABLE) !== 0;
		if (![Kind.Bool, Kind.I32, Kind.U32, Kind.F32, Kind.String, Kind.Table, Kind.Thread, Kind.Record, Kind.Array, Kind.Struct, Kind.Value].includes(baseKind)
			|| nullable && ![Kind.String, Kind.Table, Kind.Thread, Kind.Record, Kind.Array].includes(baseKind))
			throw new Error('Unsupported managed TypeRef.');
		if (baseKind === Kind.Record || baseKind === Kind.Array || baseKind === Kind.Struct) {
			if ((detail & 7) !== 0 || detail === 0) throw new Error('Invalid BLua32 nominal type address.');
			if (system || detail >= SYSTEM_ROM_SIZE) at(detail, BLUA32_TYPE_DESCRIPTOR_SIZE, 8, false);
		} else if (detail !== 0) throw new Error('Primitive BLua32 TypeRef has a detail address.');
		return { kind, detail };
	};
	for (let index = 0; index < header.typeCount; ++index) {
		const address = readLE32(bytes, directory + index * 4), offset = at(address, BLUA32_TYPE_DESCRIPTOR_SIZE, 8);
		if (addresses.has(address)) throw new Error('Duplicate BLua32 descriptor address.');
		addresses.add(address);
		const descriptorKind = readLE32(bytes, offset);
		if (descriptorKind !== 1 && descriptorKind !== 2 && descriptorKind !== 5) throw new Error('Unsupported managed descriptor kind.');
		const bodyBytes = readLE32(bytes, offset + 4), alignment = readLE32(bytes, offset + 8), stride = readLE32(bytes, offset + 12);
		const elementTypeRefAddress = readLE32(bytes, offset + 36);
		if (bodyBytes > MAIN_RAM_SIZE || (descriptorKind === 1 && (bodyBytes < 16 || (bodyBytes & 7) !== 0))
			|| ![1, 2, 4, 8].includes(alignment) || stride > MAIN_RAM_SIZE
			|| (descriptorKind === 2 ? bodyBytes !== 16 || elementTypeRefAddress === 0 : stride !== 0 || elementTypeRefAddress !== 0)
			|| readLE32(bytes, offset + 40) !== 0 || readLE32(bytes, offset + 44) !== 0)
			throw new Error('Invalid managed descriptor body, alignment or reserved fields.');
		const elementType = descriptorKind === 2 ? typeRef(elementTypeRefAddress) : undefined;
		const edgeCount = readLE32(bytes, offset + 16), edgeTableAddress = readLE32(bytes, offset + 20);
		const nameAddress = readLE32(bytes, offset + 24), name = string(nameAddress);
		if (names.has(name)) throw new Error('Duplicate nominal BLua32 descriptor.');
		names.add(name);
		const fieldCount = readLE32(bytes, offset + 28), fieldTableAddress = readLE32(bytes, offset + 32);
		if (descriptorKind === 2 && fieldCount !== 0) throw new Error('BLua32 array descriptor has fields.');
		const fieldOffset = table(fieldTableAddress, fieldCount, BLUA32_TYPE_FIELD_SIZE);
		const edgeOffset = table(edgeTableAddress, edgeCount, BLUA32_TYPE_EDGE_SIZE);
		const fields: Blua32TypeField[] = [], fieldNames = new Set<string>();
		for (let field = 0; field < fieldCount; ++field) {
			const record = fieldOffset + field * BLUA32_TYPE_FIELD_SIZE;
			const nameAddress = readLE32(bytes, record), fieldName = string(nameAddress), typeRefAddress = readLE32(bytes, record + 4);
			if (fieldNames.has(fieldName) || readLE32(bytes, record + 12) !== 0) throw new Error('Duplicate field or nonzero BLua32 field flags.');
			fieldNames.add(fieldName);
			fields.push({ name: fieldName, nameAddress, typeRefAddress, offset: readLE32(bytes, record + 8), type: typeRef(typeRefAddress) });
		}
		const edges: { offset: number; kind: number }[] = [];
		for (let edge = 0; edge < edgeCount; ++edge) {
			const record = edgeOffset + edge * BLUA32_TYPE_EDGE_SIZE, kind = readLE32(bytes, record + 4);
			if (![5, 6, 9, 13, 14, 255].includes(kind)) throw new Error('Unsupported managed trace edge or reserved bytes.');
			edges.push({ offset: readLE32(bytes, record), kind });
		}
		types.push({ address, descriptorKind, bodyBytes, alignment, stride, name, nameAddress, fieldTableAddress, edgeTableAddress,
			elementTypeRefAddress, ...(elementType === undefined ? {} : { elementType }), fields, edges });
	}
	for (const entry of contractManifest) {
		if (entry.kind === Blua32ManifestKind.ExportType) {
			if (entry.ownerDomain !== (system ? 0 : 1) || !names.has(entry.name)) throw new Error('BLua32 export does not belong to this image.');
		} else if (system || entry.ownerDomain !== 0 || names.has(entry.name)) throw new Error('Invalid R1 type import owner.');
	}
	return { types, contractManifest, typeMetadataRanges: ranges };
}

/** Foreign names and identities are resolved only against the actual loaded owner. */
export function bindBlua32TypeMetadata(metadata: Blua32TypeMetadata, imports: readonly Blua32RecordTypeImport[]): Blua32RecordTypeImport[] {
	const byAddress = new Map<number, string>(metadata.types.map(type => [type.address, type.name]));
	const importedByName = new Map(imports.map(entry => [entry.type.name, entry]));
	const imported: Blua32RecordTypeImport[] = [];
	for (const entry of metadata.contractManifest) if (entry.kind === Blua32ManifestKind.ImportType) {
		const actual = importedByName.get(entry.name);
		if (actual === undefined || !blua32BytesEqual(actual.contractBytes, entry.contractBytes))
			throw new Error('BLua32 type import differs from the loaded System contract.');
		if (byAddress.has(actual.address)) throw new Error('BLua32 type owners alias one descriptor address.');
		byAddress.set(actual.address, actual.type.name); imported.push(actual);
	}
	const closure = blua32TypeClosure(imports.map(entry => entry.type), imported.filter(entry => entry.type.exported).map(entry => entry.type.name));
	if (closure.length !== imported.length || closure.some(type => !imported.some(entry => entry.type.name === type.name)))
		throw new Error('BLua32 import manifest is not a complete reachable public closure.');
	const exports = new Map(metadata.contractManifest.filter(entry => entry.kind === Blua32ManifestKind.ExportType).map(entry => [entry.name, entry]));
	const bindType = (ref: { kind: number; detail: number }): ProgramTypeReference => {
		const kind = ref.kind & ~BLUA32_TYPE_NULLABLE;
		const name = kind === Kind.Record || kind === Kind.Array || kind === Kind.Struct ? byAddress.get(ref.detail) : '';
		if (name === undefined) throw new Error('BLua32 TypeRef is not bound to a declared descriptor owner.');
		return { kind: ref.kind, name };
	};
	const own = metadata.types.map(descriptor => {
		const type: ProgramRecordType = {
			name: descriptor.name, descriptorKind: descriptor.descriptorKind, bodyBytes: descriptor.bodyBytes,
			alignment: descriptor.alignment, stride: descriptor.stride, exported: exports.has(descriptor.name),
			fields: descriptor.fields.map(field => ({ name: field.name, offset: field.offset, type: bindType(field.type) })), edges: descriptor.edges,
			...(descriptor.elementType === undefined ? {} : { elementType: bindType(descriptor.elementType) }),
		};
		const contractBytes = encodeBlua32TypeContract(type), exported = exports.get(type.name);
		if (exported !== undefined && !blua32BytesEqual(exported.contractBytes, contractBytes))
			throw new Error('BLua32 public contract differs from its physical descriptor.');
		return { type, address: descriptor.address, contractBytes };
	});
	validateBlua32TypeLayouts([...own.map(entry => entry.type), ...imported.map(entry => entry.type)]);
	return own;
}

/** Image constants must name an admitted descriptor, including imported owners. */
export function bindBlua32ImageTypes(
	image: Blua32TypeMetadata & { readonly constants: readonly LinkedProgramConstant[] },
	imports: readonly Blua32RecordTypeImport[],
): Blua32RecordTypeImport[] {
	const own = bindBlua32TypeMetadata(image, imports);
	const addresses = new Set(own.map(entry => entry.address));
	const importedNames = new Set(image.contractManifest.filter(entry => entry.kind === Blua32ManifestKind.ImportType).map(entry => entry.name));
	for (const entry of imports) if (importedNames.has(entry.type.name)) addresses.add(entry.address);
	for (const constant of image.constants) {
		if (typeof constant === 'object' && constant !== null && constant.kind === 'type_descriptor' && !addresses.has(constant.word))
			throw new Error('BLua32 TypeId constant is not bound to a declared descriptor owner.');
	}
	return own;
}

export function assertRetainedBlua32Types(
	before: Blua32TypeMetadata & { bytes: Uint8Array; address: number },
	after: Blua32TypeMetadata & { bytes: Uint8Array; address: number },
): void {
	if (before.types.length !== after.types.length) throw new Error('Hot Resume needs a restart to change the retained type directory.');
	for (let i = 0; i < before.types.length; ++i)
		if (before.types[i].address !== after.types[i].address || before.types[i].name !== after.types[i].name)
			throw new Error('Hot Resume cannot relocate a live nominal TypeId.');
	for (const range of before.typeMetadataRanges) {
		const first = (range.address & 0x3fffffff) - before.address, next = (range.address & 0x3fffffff) - after.address;
		if (next < 0 || next > after.bytes.length - range.byteCount
			|| !blua32BytesEqual(before.bytes.subarray(first, first + range.byteCount), after.bytes.subarray(next, next + range.byteCount)))
			throw new Error('Hot Resume cannot replace metadata retained by a live TypeId; restart required.');
	}
}
