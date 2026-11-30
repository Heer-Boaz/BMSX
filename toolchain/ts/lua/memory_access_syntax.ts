import { MemoryAccessKind } from '../../../machine/ts/spec/blua32/memory_access_kind';

/** Binary32 and binary64 fields are source formats, not scalar machine operands. */
export type SourceMemoryAccessKind = Exclude<MemoryAccessKind, MemoryAccessKind.ReservedBinary32 | MemoryAccessKind.ReservedBinary64> | 'binary32' | 'binary64';

export function getMemoryAccessKindForName(name: string): SourceMemoryAccessKind | null {
	switch (name) {
		case 'mem':
			return MemoryAccessKind.Word;
		case 'mem8':
			return MemoryAccessKind.U8;
		case 'mem16le':
			return MemoryAccessKind.U16LE;
		case 'mem32le':
			return MemoryAccessKind.U32LE;
		case 'memf32le':
			return 'binary32';
		case 'memf64le':
			return 'binary64';
		default:
			return null;
	}
}
