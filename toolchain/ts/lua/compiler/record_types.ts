import { BLUA32_TYPE_NULLABLE, Blua32TypeRefKind } from '../../../../machine/ts/spec/blua32/type_format';
import { ValueTag } from '../../../../machine/ts/spec/blua32/value_tag';

export { Blua32TypeRefKind as RecordTypeKind } from '../../../../machine/ts/spec/blua32/type_format';
export const RECORD_NULLABLE = BLUA32_TYPE_NULLABLE;
export const RECORD_HEADER_BYTES = 16;
export type ProgramTypeReference = { readonly kind: number; readonly name: string };
export type ProgramRecordTypeRef = ProgramTypeReference;
export type ProgramRecordType = {
	readonly name: string;
	readonly descriptorKind: 1 | 2 | 3 | 4 | 5 | 7;
	readonly elementType?: ProgramTypeReference;
	readonly fixedLength?: number;
	readonly bodyBytes: number;
	readonly alignment: number;
	readonly stride: number;
	readonly fields: readonly { readonly name: string; readonly type: ProgramTypeReference; readonly offset: number }[];
	readonly edges: readonly { readonly offset: number; readonly kind: number }[];
	readonly exported: boolean;
};
export const recordBaseKind = (type: ProgramTypeReference): Blua32TypeRefKind => type.kind & ~RECORD_NULLABLE;
export const sameRecordType = (a: ProgramTypeReference, b: ProgramTypeReference): boolean => a.kind === b.kind && a.name === b.name;
export const RECORD_VALUE: ProgramTypeReference = { kind: Blua32TypeRefKind.Value, name: '' };
export const RECORD_NIL: ProgramTypeReference = { kind: Blua32TypeRefKind.Nil, name: '' };
export function recordReferenceTag(type: ProgramTypeReference): ValueTag {
	switch (recordBaseKind(type)) {
		case Blua32TypeRefKind.String: return ValueTag.String;
		case Blua32TypeRefKind.Table: return ValueTag.Table;
		case Blua32TypeRefKind.Thread: return ValueTag.Thread;
		case Blua32TypeRefKind.Record: return ValueTag.Record;
		case Blua32TypeRefKind.Array: return ValueTag.Array;
		default: throw new Error('Type has no managed reference tag.');
	}
}
export function recordTypeName(type: ProgramTypeReference): string {
	const names: Readonly<Record<number, string>> = { [Blua32TypeRefKind.Nil]: 'nil', [Blua32TypeRefKind.Bool]: 'bool',
		[Blua32TypeRefKind.I32]: 'i32', [Blua32TypeRefKind.U32]: 'u32', [Blua32TypeRefKind.F32]: 'f32', [Blua32TypeRefKind.String]: 'string',
		[Blua32TypeRefKind.Word]: 'word', [Blua32TypeRefKind.Addr]: 'addr',
		[Blua32TypeRefKind.Table]: 'table', [Blua32TypeRefKind.Thread]: 'thread', [Blua32TypeRefKind.Value]: 'value' };
	return (type.name || names[recordBaseKind(type)]) + (type.kind & RECORD_NULLABLE ? '?' : '');
}
