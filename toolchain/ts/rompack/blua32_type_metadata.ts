import { bindBlua32MetadataAddress } from '../../../machine/ts/spec/blua32/metadata_address';
import type { ExecutionDomainId } from '../../../machine/ts/spec/blua32/execution_domain';
import { textToByteString } from '../../../machine/ts/common/byte_string';
import { utf8FatalDecoder } from '../../../machine/ts/common/serializer/binencoder';
import { readLE32, writeLE32 } from '../../../machine/ts/common/endian';
import { CART_ROM_BASE, MAIN_RAM_SIZE, SYSTEM_ROM_SIZE } from '../../../machine/ts/spec/bmsx/memory_map';
import {
	BLUA32_STRING_LENGTH_OFFSET, BLUA32_STRING_RECORD_HEADER_SIZE, BLUA32_STRING_RECORD_KIND, BLUA32_STRING_RECORD_ROM_FLAG,
} from '../../../machine/ts/spec/blua32/image_format';
import {
	Blua32ManifestKind, Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE,
	BLUA32_TYPE_DESCRIPTOR_SIZE, BLUA32_TYPE_FIELD_SIZE, BLUA32_TYPE_REF_SIZE, BLUA32_TYPE_EDGE_SIZE, BLUA32_SIGNATURE_SIZE,
} from '../../../machine/ts/spec/blua32/type_format';
import type { ProgramSignature } from '../lua/compiler/signature';
import { blua32ContractClosure, decodeBlua32SignatureContract, encodeBlua32SignatureContract, validateBlua32Signatures } from './blua32_signature_contracts';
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
	readonly descriptorKind: ProgramRecordType['descriptorKind'];
	readonly fixedLength?: number;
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
export type Blua32SignatureImport = {
 readonly signature: ProgramSignature;
 readonly address: number;
 readonly contractBytes: Uint8Array;
};
export type Blua32SignatureDescriptor = {
 readonly address: number;
 readonly name: string;
 readonly effects: number;
 readonly variadic: boolean;
 readonly openResults: boolean;
 readonly parameterTypeRefsAddress: number;
 readonly resultTypeRefsAddress: number;
 readonly parameters: readonly { kind: number; detail: number }[];
 readonly results: readonly { kind: number; detail: number }[];
 readonly contractAddress: number;
 readonly contractBytes: Uint8Array;
};
export type Blua32BoundMetadata = { readonly types: Blua32RecordTypeImport[]; readonly signatures: Blua32SignatureImport[] };
export type Blua32TypeMetadata = {
 readonly signatures: readonly Blua32SignatureDescriptor[];
	readonly types: readonly Blua32TypeDescriptor[];
	readonly contractManifest: readonly Blua32ContractEntry[];
	/** Immutable ranges needed to retain a live TypeId, including name records. */
	readonly typeMetadataRanges: readonly { address: number; byteCount: number }[];
};
export type Blua32TypeMetadataPlan = {
	readonly endOffset: number;
	readonly header: Blua32TypeImageHeader;
	readonly addresses: ReadonlyMap<string, number>;
	readonly signatureAddresses: ReadonlyMap<string, number>;
	readonly fieldTableAddresses: ReadonlyMap<string, number>;
	write(bytes: Uint8Array, strings: Blua32RomStringLayout): void;
};

/** ROM bytes contain unqualified mapped addresses and are identical in both sockets. */
export function planBlua32TypeMetadata(
 types: readonly ProgramRecordType[], requestedImports: readonly ProgramRecordType[],
 imports: readonly Blua32RecordTypeImport[], imageAddress: number, firstOffset: number,
 signatures: readonly ProgramSignature[] = [], requestedSignatureImports: readonly ProgramSignature[] = [],
 signatureImports: readonly Blua32SignatureImport[] = [],
): Blua32TypeMetadataPlan {
 const system = imageAddress < CART_ROM_BASE;
 if (system && (requestedImports.length !== 0 || requestedSignatureImports.length !== 0))
  throw new Error('A System image cannot import its own contracts.');
 const importByName = new Map(imports.map(entry => [entry.type.name, entry]));
 const signatureByName = new Map(signatureImports.map(entry => [entry.signature.name, entry]));
 const imported = requestedImports.map(type => {
  const entry = importByName.get(type.name);
  if (entry === undefined || !blua32BytesEqual(encodeBlua32TypeContract(type), entry.contractBytes))
   throw new Error('BLua32 imported type contract does not match its System owner.');
  return entry;
 });
 const importedSignatures = requestedSignatureImports.map(signature => {
  const entry = signatureByName.get(signature.name);
  if (entry === undefined || !blua32BytesEqual(encodeBlua32SignatureContract(signature), entry.contractBytes))
   throw new Error('BLua32 imported signature does not match its System owner.');
  return entry;
 });
 const allTypes = [...types, ...imported.map(entry => entry.type)];
 const allSignatures = [...signatures, ...importedSignatures.map(entry => entry.signature)];
 validateBlua32TypeLayouts(allTypes); validateBlua32Signatures(allSignatures, allTypes);
 const expectedClosure = blua32ContractClosure(imports.map(entry => entry.type), signatureImports.map(entry => entry.signature),
  [...imported.filter(entry => entry.type.exported).map(entry => entry.type.name), ...importedSignatures.map(entry => entry.signature.name)]);
 if (expectedClosure.types.length !== imported.length || expectedClosure.signatures.length !== importedSignatures.length
  || expectedClosure.types.some(type => !requestedImports.some(entry => entry.name === type.name))
  || expectedClosure.signatures.some(signature => !requestedSignatureImports.some(entry => entry.name === signature.name)))
  throw new Error('BLua32 imports are not the exact reachable contract closure.');
 const address = (offset: number) => imageAddress + offset;
 let offset = align(imageAddress + firstOffset, 8) - imageAddress;
 const descriptors = types.map(type => {
  const descriptor = offset; offset += BLUA32_TYPE_DESCRIPTOR_SIZE;
  return { type, descriptor, fields: 0, refs: 0, edges: 0, element: 0 };
 });
 const signatureDescriptors = signatures.map(signature => {
  const descriptor = offset; offset += BLUA32_SIGNATURE_SIZE;
  return { signature, descriptor, parameters: 0, results: 0 };
 });
 const addresses = new Map<string, number>(imported.map(entry => [entry.type.name, entry.address]));
 const signatureAddresses = new Map<string, number>(importedSignatures.map(entry => [entry.signature.name, entry.address]));
 const fieldTableAddresses = new Map<string, number>();
 for (const item of descriptors) addresses.set(item.type.name, address(item.descriptor));
 for (const item of signatureDescriptors) signatureAddresses.set(item.signature.name, address(item.descriptor));
 for (const item of descriptors) {
  if (item.type.fields.length !== 0) {
   item.fields = offset; offset += item.type.fields.length * BLUA32_TYPE_FIELD_SIZE;
   item.refs = offset; offset += item.type.fields.length * BLUA32_TYPE_REF_SIZE;
  }
  fieldTableAddresses.set(item.type.name, item.fields === 0 ? 0 : address(item.fields));
  if (item.type.edges.length !== 0) { item.edges = offset; offset += item.type.edges.length * BLUA32_TYPE_EDGE_SIZE; }
  if (item.type.descriptorKind === 2 || item.type.descriptorKind === 7) { item.element = offset; offset += BLUA32_TYPE_REF_SIZE; }
 }
 for (const item of signatureDescriptors) {
  if (item.signature.parameters.length !== 0) { item.parameters = offset; offset += item.signature.parameters.length * BLUA32_TYPE_REF_SIZE; }
  if (item.signature.results.length !== 0) { item.results = offset; offset += item.signature.results.length * BLUA32_TYPE_REF_SIZE; }
 }
 const directory = types.length === 0 ? 0 : offset;
 offset += types.length * 4;
 const signatureDirectory = signatures.length === 0 ? 0 : offset;
 offset += signatures.length * 4;
 const entries: Blua32ContractEntry[] = [
  ...types.filter(type => type.exported).map(type => ({ kind: Blua32ManifestKind.ExportType as const,
   name: type.name, ownerDomain: (system ? 0 : 1) as 0 | 1, contractBytes: encodeBlua32TypeContract(type) })),
  ...imported.map(entry => ({ kind: Blua32ManifestKind.ImportType as const, name: entry.type.name,
   ownerDomain: 0 as const, contractBytes: entry.contractBytes })),
  ...signatures.map(signature => ({ kind: Blua32ManifestKind.ExportFunction as const,
   name: signature.name, ownerDomain: (system ? 0 : 1) as 0 | 1, contractBytes: encodeBlua32SignatureContract(signature) })),
  ...importedSignatures.map(entry => ({ kind: Blua32ManifestKind.ImportFunction as const, name: entry.signature.name,
   ownerDomain: 0 as const, contractBytes: entry.contractBytes })),
 ];
 const manifest = encodeBlua32ContractManifest(entries), manifestOffset = offset;
 offset += manifest.length;
 const contractLocations = new Map<string, { offset: number; bytes: number }>();
 for (let at = 4, index = 0; index < readLE32(manifest, 0); ++index) {
  const nameBytes = readLE32(manifest, at + 4), contractBytes = readLE32(manifest, at + 8);
  const name = utf8FatalDecoder.decode(manifest.subarray(at + 16, at + 16 + nameBytes));
  const contract = at + 16 + align(nameBytes, 4);
  contractLocations.set(name, { offset: manifestOffset + contract, bytes: contractBytes });
  at = contract + align(contractBytes, 4);
 }
 const header: Blua32TypeImageHeader = {
  typeDirectoryAddress: directory === 0 ? 0 : address(directory), typeCount: types.length,
  signatureDirectoryAddress: signatureDirectory === 0 ? 0 : address(signatureDirectory), signatureCount: signatures.length,
  contractManifestAddress: address(manifestOffset), contractManifestByteCount: manifest.length,
 };
 return { endOffset: offset, header, addresses, signatureAddresses, fieldTableAddresses, write(bytes, strings) {
  const stringAddress = (name: string) => strings.addressOf(textToByteString(name));
  const writeRef = (offset: number, ref: ProgramTypeReference): void => {
   writeLE32(bytes, offset, ref.kind >>> 0);
   const target = (ref.kind & ~BLUA32_TYPE_NULLABLE) === Kind.Fn ? signatureAddresses : addresses;
   const detail = ref.name === '' ? 0 : target.get(ref.name);
   if (detail === undefined) throw new Error('BLua32 metadata reference has no named owner.');
   writeLE32(bytes, offset + 4, detail);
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
   if (type.descriptorKind === 7) writeLE32(bytes, at + 40, type.fixedLength!);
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
  for (let index = 0; index < signatureDescriptors.length; ++index) {
   const item = signatureDescriptors[index], signature = item.signature, at = item.descriptor;
   writeLE32(bytes, signatureDirectory + index * 4, address(at));
   writeLE32(bytes, at, signature.parameters.length); writeLE32(bytes, at + 4, signature.results.length);
   writeLE32(bytes, at + 8, signature.effects); writeLE32(bytes, at + 12, +signature.variadic | (+signature.openResults << 1));
   writeLE32(bytes, at + 16, item.parameters === 0 ? 0 : address(item.parameters));
   writeLE32(bytes, at + 20, item.results === 0 ? 0 : address(item.results));
   const contract = contractLocations.get(signature.name)!;
   writeLE32(bytes, at + 24, address(contract.offset)); writeLE32(bytes, at + 28, contract.bytes);
   for (let parameter = 0; parameter < signature.parameters.length; ++parameter) writeRef(item.parameters + parameter * 8, signature.parameters[parameter]);
   for (let result = 0; result < signature.results.length; ++result) writeRef(item.results + result * 8, signature.results[result]);
  }
  bytes.set(manifest, manifestOffset);
 } };
}

export function readBlua32TypeMetadata(bytes: Uint8Array, imageAddress: number, header: Blua32TypeImageHeader, domain: ExecutionDomainId): Blua32TypeMetadata {
	const system = imageAddress < CART_ROM_BASE;
	if (system !== (domain === -1)) throw new Error('BLua32 metadata owner domain disagrees with its mapped address.');
	const qualifier = system ? 0 : domain === 0 ? 0x40000000 : 0xc0000000;
	const bind = (address: number): number => {
		if ((address & 0xc0000000) !== 0) throw new Error('Immutable BLua32 metadata contains a socket-qualified address.');
		return bindBlua32MetadataAddress(address, domain);
	};
	const pointer = (offset: number): number => bind(readLE32(bytes, offset));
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
	if (header.contractManifestByteCount < 4) throw new Error('BLua32 image has no complete contract manifest.');
	const manifestOffset = at(bind(header.contractManifestAddress), header.contractManifestByteCount, 4, false);
	const contractManifest = decodeBlua32ContractManifest(bytes.subarray(manifestOffset, manifestOffset + header.contractManifestByteCount));
	const directory = table(bind(header.typeDirectoryAddress), header.typeCount, 4);
	const signatureDirectory = table(bind(header.signatureDirectoryAddress), header.signatureCount, 4);
	const types: Blua32TypeDescriptor[] = [], signatures: Blua32SignatureDescriptor[] = [], names = new Set<string>(), addresses = new Set<number>();
	const typeRef = (address: number): { kind: number; detail: number } => {
		const ref = at(address, BLUA32_TYPE_REF_SIZE), kind = readLE32(bytes, ref), detail = pointer(ref + 4);
		const baseKind = kind & ~BLUA32_TYPE_NULLABLE, nullable = (kind & BLUA32_TYPE_NULLABLE) !== 0;
		if (![Kind.Nil, Kind.Bool, Kind.I32, Kind.U32, Kind.F32, Kind.Word, Kind.Addr, Kind.String, Kind.Table, Kind.Thread, Kind.Fn, Kind.Record, Kind.Array, Kind.Struct, Kind.Value, Kind.U8, Kind.I8, Kind.U16, Kind.I16, Kind.F64Storage, Kind.ConstStringIndex, Kind.FixedArray].includes(baseKind)
			|| nullable && ![Kind.String, Kind.Table, Kind.Thread, Kind.Fn, Kind.Record, Kind.Array].includes(baseKind))
			throw new Error('Unsupported managed TypeRef.');
		if (baseKind === Kind.Record || baseKind === Kind.Array || baseKind === Kind.Struct || baseKind === Kind.FixedArray || baseKind === Kind.Fn) {
			if ((detail & 7) !== 0 || detail === 0) throw new Error('Invalid BLua32 nominal type address.');
			if (system || detail >= SYSTEM_ROM_SIZE) at(detail, baseKind === Kind.Fn ? BLUA32_SIGNATURE_SIZE : BLUA32_TYPE_DESCRIPTOR_SIZE, 8, false);
		} else if (detail !== 0) throw new Error('Primitive BLua32 TypeRef has a detail address.');
		return { kind, detail };
	};
	for (let index = 0; index < header.typeCount; ++index) {
		const address = pointer(directory + index * 4), offset = at(address, BLUA32_TYPE_DESCRIPTOR_SIZE, 8);
		if (addresses.has(address)) throw new Error('Duplicate BLua32 descriptor address.');
		addresses.add(address);
		const descriptorKind = readLE32(bytes, offset);
		if (![1, 2, 3, 4, 5, 7].includes(descriptorKind)) throw new Error('Unsupported managed descriptor kind.');
		const bodyBytes = readLE32(bytes, offset + 4), alignment = readLE32(bytes, offset + 8), stride = readLE32(bytes, offset + 12);
		const elementTypeRefAddress = pointer(offset + 36), flags = readLE32(bytes, offset + 40);
		if (bodyBytes > MAIN_RAM_SIZE || ([1, 3, 4].includes(descriptorKind) && (bodyBytes < (descriptorKind === 3 ? 24 : 16) || (bodyBytes & 7) !== 0))
			|| ![1, 2, 4, 8].includes(alignment) || stride > MAIN_RAM_SIZE
			|| ([2, 7].includes(descriptorKind) ? elementTypeRefAddress === 0 || (descriptorKind === 2 && bodyBytes !== 16) : stride !== 0 || elementTypeRefAddress !== 0)
			|| (descriptorKind !== 7 && flags !== 0) || readLE32(bytes, offset + 44) !== 0)
			throw new Error('Invalid managed descriptor body, alignment or reserved fields.');
		const elementType = descriptorKind === 2 || descriptorKind === 7 ? typeRef(elementTypeRefAddress) : undefined;
		const edgeCount = readLE32(bytes, offset + 16), edgeTableAddress = pointer(offset + 20);
		const nameAddress = pointer(offset + 24), name = string(nameAddress);
		if (names.has(name)) throw new Error('Duplicate nominal BLua32 descriptor.');
		names.add(name);
		const fieldCount = readLE32(bytes, offset + 28), fieldTableAddress = pointer(offset + 32);
		if ((descriptorKind === 2 || descriptorKind === 7) && fieldCount !== 0) throw new Error('BLua32 array descriptor has fields.');
		const fieldOffset = table(fieldTableAddress, fieldCount, BLUA32_TYPE_FIELD_SIZE);
		const edgeOffset = table(edgeTableAddress, edgeCount, BLUA32_TYPE_EDGE_SIZE);
		const fields: Blua32TypeField[] = [], fieldNames = new Set<string>();
		for (let field = 0; field < fieldCount; ++field) {
			const record = fieldOffset + field * BLUA32_TYPE_FIELD_SIZE;
			const nameAddress = pointer(record), fieldName = string(nameAddress), typeRefAddress = pointer(record + 4);
			if (fieldNames.has(fieldName) || readLE32(bytes, record + 12) !== 0) throw new Error('Duplicate field or nonzero BLua32 field flags.');
			fieldNames.add(fieldName);
			fields.push({ name: fieldName, nameAddress, typeRefAddress, offset: readLE32(bytes, record + 8), type: typeRef(typeRefAddress) });
		}
		const edges: { offset: number; kind: number }[] = [];
		for (let edge = 0; edge < edgeCount; ++edge) {
			const record = edgeOffset + edge * BLUA32_TYPE_EDGE_SIZE, kind = readLE32(bytes, record + 4);
			if (![5, 6, 7, 9, 13, 14, 16, 255].includes(kind)) throw new Error('Unsupported managed trace edge or reserved bytes.');
			edges.push({ offset: readLE32(bytes, record), kind });
		}
		types.push({ address, descriptorKind: descriptorKind as ProgramRecordType['descriptorKind'], bodyBytes, alignment, stride, name, nameAddress, fieldTableAddress, edgeTableAddress,
			...(descriptorKind === 7 ? { fixedLength: flags } : {}),
			elementTypeRefAddress, ...(elementType === undefined ? {} : { elementType }), fields, edges });
	}
 const signatureContracts = new Map<number, Blua32ContractEntry>();
 for (let cursor = manifestOffset + 4, index = 0; index < contractManifest.length; ++index) {
  const entry = contractManifest[index], length = readLE32(bytes, cursor + 4), contractBytes = readLE32(bytes, cursor + 8);
  const contractOffset = cursor + 16 + align(length, 4);
  if (entry.kind === Blua32ManifestKind.ExportFunction)
   signatureContracts.set(bind(imageAddress + contractOffset), entry);
  cursor = contractOffset + align(contractBytes, 4);
 }
 for (let index = 0; index < header.signatureCount; ++index) {
  const address = pointer(signatureDirectory + index * 4), offset = at(address, BLUA32_SIGNATURE_SIZE, 8);
  if (addresses.has(address)) throw new Error('Duplicate BLua32 signature or type address.');
  addresses.add(address);
  const parameterCount = readLE32(bytes, offset), resultCount = readLE32(bytes, offset + 4);
  const effects = readLE32(bytes, offset + 8), flags = readLE32(bytes, offset + 12);
  const parameterTypeRefsAddress = pointer(offset + 16), resultTypeRefsAddress = pointer(offset + 20);
  const parameterOffset = table(parameterTypeRefsAddress, parameterCount, 8), resultOffset = table(resultTypeRefsAddress, resultCount, 8);
  const contractAddress = pointer(offset + 24), contractByteCount = readLE32(bytes, offset + 28);
  const entry = signatureContracts.get(contractAddress);
  if (entry === undefined || entry.contractBytes.length !== contractByteCount || names.has(entry.name))
   throw new Error('BLua32 signature does not name one unique manifest contract.');
  const contractOffset = at(contractAddress, contractByteCount);
  const contractBytes = bytes.subarray(contractOffset, contractOffset + contractByteCount);
  const canonical = decodeBlua32SignatureContract(entry.name, contractBytes, true);
  if (canonical.effects !== effects || +canonical.variadic + 2 * +canonical.openResults !== flags
   || canonical.parameters.length !== parameterCount || canonical.results.length !== resultCount)
   throw new Error('BLua32 signature header differs from its canonical contract.');
  const parameters: { kind: number; detail: number }[] = [], results: { kind: number; detail: number }[] = [];
  for (let parameter = 0; parameter < parameterCount; ++parameter)
   parameters.push(typeRef(bind(imageAddress + parameterOffset + parameter * 8)));
  for (let result = 0; result < resultCount; ++result)
   results.push(typeRef(bind(imageAddress + resultOffset + result * 8)));
  names.add(entry.name);
  signatures.push({ address, name: entry.name, effects, variadic: canonical.variadic, openResults: canonical.openResults,
   parameterTypeRefsAddress, resultTypeRefsAddress, parameters, results, contractAddress, contractBytes });
 }
 for (const entry of contractManifest) {
  if (entry.kind === Blua32ManifestKind.ExportType || entry.kind === Blua32ManifestKind.ExportFunction) {
   if (entry.ownerDomain !== (system ? 0 : 1) || !names.has(entry.name)) throw new Error('BLua32 export does not belong to this image.');
  } else if (system || entry.ownerDomain !== 0 || names.has(entry.name)) throw new Error('Invalid BLua32 contract import owner.');
 }
 return { types, signatures, contractManifest, typeMetadataRanges: ranges };
}

/** Foreign identities are bound against the loaded owner, including Fn contracts. */
export function bindBlua32TypeMetadata(metadata: Blua32TypeMetadata, imports: readonly Blua32RecordTypeImport[],
 signatureImports: readonly Blua32SignatureImport[] = []): Blua32BoundMetadata {
 const byAddress = new Map<number, string>(metadata.types.map(type => [type.address, type.name]));
 const signaturesByAddress = new Map(metadata.signatures.map(signature => [signature.address, signature.name]));
 const importedByName = new Map(imports.map(entry => [entry.type.name, entry]));
 const signaturesByName = new Map(signatureImports.map(entry => [entry.signature.name, entry]));
 const imported: Blua32RecordTypeImport[] = [], importedSignatures: Blua32SignatureImport[] = [];
 for (const entry of metadata.contractManifest) {
  if (entry.kind === Blua32ManifestKind.ImportType) {
   const actual = importedByName.get(entry.name);
   if (actual === undefined || !blua32BytesEqual(actual.contractBytes, entry.contractBytes))
    throw new Error('BLua32 type import differs from the loaded System contract.');
   if (byAddress.has(actual.address) || signaturesByAddress.has(actual.address)) throw new Error('BLua32 contract owners alias one address.');
   byAddress.set(actual.address, actual.type.name); imported.push(actual);
  } else if (entry.kind === Blua32ManifestKind.ImportFunction) {
   const actual = signaturesByName.get(entry.name);
   if (actual === undefined || !blua32BytesEqual(actual.contractBytes, entry.contractBytes))
    throw new Error('BLua32 signature import differs from the loaded System contract.');
   if (byAddress.has(actual.address) || signaturesByAddress.has(actual.address)) throw new Error('BLua32 contract owners alias one address.');
   signaturesByAddress.set(actual.address, actual.signature.name); importedSignatures.push(actual);
  }
 }
 const closure = blua32ContractClosure(imports.map(entry => entry.type), signatureImports.map(entry => entry.signature),
  [...imported.filter(entry => entry.type.exported).map(entry => entry.type.name), ...importedSignatures.map(entry => entry.signature.name)]);
 if (closure.types.length !== imported.length || closure.signatures.length !== importedSignatures.length
  || closure.types.some(type => !imported.some(entry => entry.type.name === type.name))
  || closure.signatures.some(signature => !importedSignatures.some(entry => entry.signature.name === signature.name)))
  throw new Error('BLua32 import manifest is not a complete reachable contract closure.');
 const exports = new Map(metadata.contractManifest.filter(entry => entry.kind === Blua32ManifestKind.ExportType).map(entry => [entry.name, entry]));
 const bindType = (ref: { kind: number; detail: number }): ProgramTypeReference => {
  const kind = ref.kind & ~BLUA32_TYPE_NULLABLE;
  const name = kind === Kind.Fn ? signaturesByAddress.get(ref.detail)
   : [Kind.Record, Kind.Array, Kind.Struct, Kind.FixedArray].includes(kind) ? byAddress.get(ref.detail) : '';
  if (name === undefined) throw new Error('BLua32 TypeRef is not bound to a declared contract owner.');
  return { kind: ref.kind, name };
 };
 const own = metadata.types.map(descriptor => {
  const type: ProgramRecordType = {
   name: descriptor.name, descriptorKind: descriptor.descriptorKind, bodyBytes: descriptor.bodyBytes,
   alignment: descriptor.alignment, stride: descriptor.stride, exported: exports.has(descriptor.name),
   fields: descriptor.fields.map(field => ({ name: field.name, offset: field.offset, type: bindType(field.type) })), edges: descriptor.edges,
   ...(descriptor.elementType === undefined ? {} : { elementType: bindType(descriptor.elementType) }),
   ...(descriptor.fixedLength === undefined ? {} : { fixedLength: descriptor.fixedLength }),
  };
  const contractBytes = encodeBlua32TypeContract(type), exported = exports.get(type.name);
  if (exported !== undefined && !blua32BytesEqual(exported.contractBytes, contractBytes))
   throw new Error('BLua32 public contract differs from its physical descriptor.');
  return { type, address: descriptor.address, contractBytes };
 });
 const ownSignatures = metadata.signatures.map(descriptor => {
  const signature: ProgramSignature = { name: descriptor.name, parameters: descriptor.parameters.map(bindType),
   results: descriptor.results.map(bindType), effects: descriptor.effects, variadic: descriptor.variadic, openResults: descriptor.openResults,
   exported: true };
  const contractBytes = encodeBlua32SignatureContract(signature);
  if (!blua32BytesEqual(contractBytes, descriptor.contractBytes)) throw new Error('BLua32 signature contract differs from its physical type references.');
  return { signature, address: descriptor.address, contractBytes };
 });
 const types = [...own.map(entry => entry.type), ...imported.map(entry => entry.type)];
 validateBlua32TypeLayouts(types);
 validateBlua32Signatures([...ownSignatures.map(entry => entry.signature), ...importedSignatures.map(entry => entry.signature)], types);
 return { types: own, signatures: ownSignatures };
}

/** Constants and functions bind to the same admitted immutable metadata graph. */
export function bindBlua32ImageContracts(
 image: Blua32TypeMetadata & { readonly constants: readonly LinkedProgramConstant[] },
 imports: readonly Blua32RecordTypeImport[], signatureImports: readonly Blua32SignatureImport[] = [],
): Blua32BoundMetadata {
 const own = bindBlua32TypeMetadata(image, imports, signatureImports);
 const addresses = new Set(own.types.map(entry => entry.address));
 const signatureAddresses = new Set(own.signatures.map(entry => entry.address));
 const importedSignatures = new Set(image.contractManifest.filter(entry => entry.kind === Blua32ManifestKind.ImportFunction).map(entry => entry.name));
 const importedNames = new Set(image.contractManifest.filter(entry => entry.kind === Blua32ManifestKind.ImportType).map(entry => entry.name));
 for (const entry of imports) if (importedNames.has(entry.type.name)) addresses.add(entry.address);
 for (const entry of signatureImports) if (importedSignatures.has(entry.signature.name)) signatureAddresses.add(entry.address);
 for (const constant of image.constants) {
  if (typeof constant === 'object' && constant !== null) {
   if (constant.kind === 'type_descriptor' && !addresses.has(constant.word)) throw new Error('BLua32 TypeId constant is not bound to a declared descriptor owner.');
   if (constant.kind === 'signature_descriptor' && !signatureAddresses.has(constant.word)) throw new Error('BLua32 SignatureId constant is not bound to a declared signature owner.');
  }
 }
 return own;
}

export function assertRetainedBlua32Types(
	before: Blua32TypeMetadata & { bytes: Uint8Array; address: number },
	after: Blua32TypeMetadata & { bytes: Uint8Array; address: number },
): void {
	if (before.signatures.length !== after.signatures.length) throw new Error('Hot Resume needs a restart to change the retained signature directory.');
	for (let i = 0; i < before.signatures.length; ++i)
		if (before.signatures[i].address !== after.signatures[i].address || before.signatures[i].name !== after.signatures[i].name)
			throw new Error('Hot Resume cannot relocate a live SignatureId.');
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
