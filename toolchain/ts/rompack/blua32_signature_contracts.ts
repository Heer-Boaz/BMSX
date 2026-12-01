import { Blua32Effect as Effect, BLUA32_EFFECT_MASK, Blua32TypeRefKind as Kind, BLUA32_TYPE_NULLABLE } from '../../../machine/ts/spec/blua32/type_format';
import type { ProgramSignature } from '../lua/compiler/signature';
import type { ProgramRecordType, ProgramTypeReference } from '../lua/compiler/record_types';
import { ContractReader, ContractWriter, readTypeRef, writeTypeRef } from './blua32_type_contracts';

export function expandedBlua32Effects(effects: number): number {
	if (!Number.isInteger(effects) || effects < 0 || (effects & ~BLUA32_EFFECT_MASK) !== 0)
		throw new Error('Invalid BLua32 effect mask.');
	if (effects & Effect.Alloc) effects |= Effect.ReadHeap | Effect.WriteHeap | Effect.Gc | Effect.Suspend | Effect.Trap;
	if (effects & Effect.WriteHeap) effects |= Effect.ReadHeap;
	return effects;
}

export function encodeBlua32SignatureContract(signature: ProgramSignature): Uint8Array {
	if (expandedBlua32Effects(signature.effects) !== signature.effects)
		throw new Error('BLua32 signature effects are not expanded.');
	const writer = new ContractWriter();
	writer.word(signature.effects);
	writer.word(+signature.variadic | (+signature.openResults << 1));
	writer.word(signature.parameters.length); writer.word(signature.results.length);
	for (const type of signature.parameters) writeTypeRef(writer, type);
	for (const type of signature.results) writeTypeRef(writer, type);
	return writer.finish();
}

export function decodeBlua32SignatureContract(name: string, bytes: Uint8Array, exported: boolean): ProgramSignature {
	const reader = new ContractReader(bytes);
	const effects = reader.word(), flags = reader.word(), parameters = reader.word(), results = reader.word();
	if (expandedBlua32Effects(effects) !== effects || (flags & ~3) !== 0)
		throw new Error('Invalid BLua32 signature effects or flags.');
	reader.count(parameters + results, 8);
	const parameterTypes: ProgramTypeReference[] = [], resultTypes: ProgramTypeReference[] = [];
	for (let index = 0; index < parameters; ++index) parameterTypes.push(readTypeRef(reader));
	for (let index = 0; index < results; ++index) resultTypes.push(readTypeRef(reader));
	reader.finish();
	return { name, effects, parameters: parameterTypes, results: resultTypes, variadic: (flags & 1) !== 0,
		openResults: (flags & 2) !== 0, exported };
}

/** A signature is complete independently of callers and physical register homes. */
export function validateBlua32Signatures(signatures: readonly ProgramSignature[], types: readonly ProgramRecordType[]): void {
	const named = new Map<string, ProgramSignature>(), layouts = new Map(types.map(type => [type.name, type]));
	for (const signature of signatures) {
		if (signature.name.length === 0 || named.has(signature.name) || layouts.has(signature.name))
			throw new Error('BLua32 signature names must be unique qualified contracts.');
		if (expandedBlua32Effects(signature.effects) !== signature.effects)
			throw new Error('BLua32 signature effects are not expanded.');
		named.set(signature.name, signature);
	}
	const state = new Map<string, number>();
	const visit = (signature: ProgramSignature): void => {
		if (state.get(signature.name) === 2) return;
		if (state.get(signature.name) === 1) throw new Error('Recursive BLua32 function-type alias.');
		state.set(signature.name, 1);
		for (const ref of [...signature.parameters, ...signature.results]) {
			const kind = ref.kind & ~BLUA32_TYPE_NULLABLE;
			if (ref.kind & BLUA32_TYPE_NULLABLE && ![Kind.String, Kind.Table, Kind.Thread, Kind.Fn, Kind.Record, Kind.Array].includes(kind))
				throw new Error('Invalid nullable BLua32 signature type.');
			if (kind === Kind.Fn) {
				const target = named.get(ref.name);
				if (target === undefined) throw new Error('BLua32 callable signature is unresolved.');
				visit(target);
			} else if (kind === Kind.Record || kind === Kind.Array || kind === Kind.Struct) {
				const target = layouts.get(ref.name);
				if (target === undefined || (kind === Kind.Record ? target.descriptorKind !== 1 && target.descriptorKind !== 4
					: target.descriptorKind !== (kind === Kind.Array ? 2 : 5)))
					throw new Error('BLua32 signature nominal type is unresolved.');
			} else if (![Kind.Nil, Kind.Bool, Kind.I32, Kind.U32, Kind.F32, Kind.Word, Kind.Addr, Kind.String, Kind.Table, Kind.Thread, Kind.Value].includes(kind)
				|| ref.name !== '') throw new Error('Invalid BLua32 signature value type.');
		}
		state.set(signature.name, 2);
	};
	for (const signature of signatures) visit(signature);
	for (const type of types) {
		for (const ref of [...type.fields.map(field => field.type), ...(type.elementType === undefined ? [] : [type.elementType])])
			if ((ref.kind & ~BLUA32_TYPE_NULLABLE) === Kind.Fn && !named.has(ref.name))
				throw new Error('BLua32 stored callable signature is unresolved.');
	}
}

/** Named type and signature graphs share one canonical manifest namespace. */
export function blua32ContractClosure(types: readonly ProgramRecordType[], signatures: readonly ProgramSignature[], roots: readonly string[]): {
	types: ProgramRecordType[]; signatures: ProgramSignature[];
} {
	const layouts = new Map(types.map(type => [type.name, type])), calls = new Map(signatures.map(signature => [signature.name, signature]));
	const seen = new Set<string>(), pending = roots.slice(), result = { types: [] as ProgramRecordType[], signatures: [] as ProgramSignature[] };
	while (pending.length !== 0) {
		const name = pending.pop()!;
		if (seen.has(name)) continue;
		seen.add(name);
		const type = layouts.get(name), signature = calls.get(name);
		if (type !== undefined && signature !== undefined || type === undefined && signature === undefined)
			throw new Error('BLua32 named contract closure is incomplete or ambiguous.');
		if (type !== undefined) {
			result.types.push(type);
			for (const field of type.fields) if (field.type.name !== '') pending.push(field.type.name);
			if (type.elementType?.name) pending.push(type.elementType.name);
		} else {
			result.signatures.push(signature!);
			for (const ref of [...signature!.parameters, ...signature!.results]) if (ref.name !== '') pending.push(ref.name);
		}
	}
	return result;
}
