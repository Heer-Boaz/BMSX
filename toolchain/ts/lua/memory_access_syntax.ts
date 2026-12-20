import { MemoryAccessKind } from 'bmsx-spec/blua32/memory_access_kind';

export function getMemoryAccessKindForName(name: string): MemoryAccessKind | null {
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
			return MemoryAccessKind.F32LE;
		case 'memf64le':
			return MemoryAccessKind.F64LE;
		default:
			return null;
	}
}

/** Signedness affects loads only; both compilers emit the width's unsigned store. */
export function memoryStoreKind(kind: MemoryAccessKind): MemoryAccessKind {
	return kind === MemoryAccessKind.I8 ? MemoryAccessKind.U8 : kind === MemoryAccessKind.I16LE ? MemoryAccessKind.U16LE : kind;
}
