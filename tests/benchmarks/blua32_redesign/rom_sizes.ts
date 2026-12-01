import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { RomImage } from '../../../machine/ts/rompack/image';
import { decodeRomToc } from '../../../machine/ts/rompack/toc';
import { decodeBlua32RomImage } from '../../../toolchain/ts/rompack/blua32_image';
import { BLUA32_SYMBOLS_IMAGE_ID } from '../../../toolchain/ts/rompack/blua32_symbols';
import { BLUA32_DIAGNOSTICS_IMAGE_ID } from '../../../toolchain/ts/rompack/blua32_diagnostics';
import { BLUA32_TYPE_DESCRIPTOR_SIZE, BLUA32_TYPE_REF_SIZE } from '../../../machine/ts/spec/blua32/type_format';

/** Payload extents, without decoding the large host symbols graph. These are not additive categories. */
export function romSizes(image: RomImage, base: number) {
  const { bytes, header } = image;
  const entries = decodeRomToc(bytes.subarray(header.tocOffset, header.tocOffset + header.tocLength)).entries;
  const layout = decodeBlua32RomImage(bytes, base, (base) < 0x10000000 ? -1 : 0);
  assert.ok(layout, 'The baseline requires an executable BLua32 ROM');
  const payloadBytes = (id: string) => {
    const entry = entries.find(candidate => candidate.resid === id);
    return entry === undefined || entry.start === undefined ? 0 : entry.end! - entry.start;
  };
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'), romBytes: bytes.byteLength,
    executableTextSha256: createHash('sha256').update(layout.textBytes).digest('hex'),
    executableTextBytes: layout.header.textByteCount, executableImageBytes: header.blua32ImageByteCount,
    hostDebugSymbolsPayloadBytes: payloadBytes(BLUA32_SYMBOLS_IMAGE_ID),
    diagnosticDirectoryPayloadBytes: payloadBytes(BLUA32_DIAGNOSTICS_IMAGE_ID),
    embeddedLuaSourcePayloadBytes: entries.reduce((sum, entry) =>
      sum + (entry.type === 'lua' && entry.start !== undefined ? entry.end! - entry.start : 0), 0),
    tocBytes: header.tocLength, packageMetadataBytes: header.metadataLength,
    typeDescriptorBytes: layout.types.length * BLUA32_TYPE_DESCRIPTOR_SIZE,
    arrayElementTypeRefBytes: new Set(layout.types.filter(type => type.descriptorKind === 2)
      .map(type => type.elementTypeRefAddress)).size * BLUA32_TYPE_REF_SIZE,
    typeContractManifestBytes: layout.header.contractManifestByteCount,
    types: layout.types.map(type => ({ name: type.name, kind: type.descriptorKind, bodyBytes: type.bodyBytes,
      stride: type.stride, fields: type.fields.length, edges: type.edges.length })),
  };
}
