import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { ValueMoveKind } from '../../machine/ts/spec/blua32/instruction_format';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';
import { selectWordNumericOperation } from '../../toolchain/ts/lua/compiler/word_numeric';
import { CallOperation, TableOperation, decodeValueCount } from '../../toolchain/ts/lua/compiler/ir_opcode';
import { WordValueWidth, wordValueWidth, type SsaValueTypeObserver } from '../../toolchain/ts/lua/compiler/optimizer/value_types';
import { OPCODE_NAMES } from '../../toolchain/ts/lua/opcode_metadata';

const guestOperations = [
	'ReadLink', 'WriteCapture', 'ReadCapture', 'ArgumentCount', 'Varargs', 'Return', 'Call',
	...OPCODE_NAMES,
	'Get', 'Set', 'GetInteger', 'SetInteger', 'GetField', 'SetField', 'CopyPair', 'Negate', 'Equal', 'Less', 'LessEqual', 'Divide', 'FloorDivide', 'Modulus', 'BitwiseNot', 'BitwiseAnd', 'BitwiseOr', 'BitwiseXor', 'ShiftLeft', 'ShiftRight',
];

type Count = { sites: number; inputs: number; knownInputs: number; outputs: number; knownOutputs: number; pairs: number; directNumericSites: number };

const enum ReadOrigin { Field = 1, Other = 2 }

function fieldReadOrigins(rows: readonly Instruction[], ssa: NonNullable<Parameters<SsaValueTypeObserver['values']>[1]['ssa']>): Uint8Array {
	const { valueDef, valueReg, phiByBlock, instrUses } = ssa;
	const origins = new Uint8Array(valueDef.length);
	const users: (number[] | undefined)[] = new Array(valueDef.length);
	const pending: number[] = [];
	for (let value = 0; value < valueDef.length; ++value) {
		const { kind, index } = valueDef[value];
		if (kind === 'phi') {
			for (const input of phiByBlock[index].get(valueReg[value])!.args)
				if (input >= 0) (users[input] ??= []).push(value);
			continue;
		}
		if (index >= 0) {
			const row = rows[index];
			if (row.op === OpCode.MOV && row.c === ValueMoveKind.Copy) {
				const input = instrUses[index]?.find(use => use.field === 'b');
				if (input !== undefined) {
					(users[input.valueId] ??= []).push(value);
					continue;
				}
			}
			if (row.op === TableOperation.GetField) {
				origins[value] = ReadOrigin.Field;
				pending.push(value);
				continue;
			}
		}
		origins[value] = ReadOrigin.Other;
		pending.push(value);
	}
	while (pending.length) {
		const source = pending.pop()!;
		const targets = users[source];
		if (targets === undefined) continue;
		for (const target of targets) {
			const combined = origins[target] | origins[source];
			if (combined === origins[target]) continue;
			origins[target] = combined;
			pending.push(target);
		}
	}
	return origins;
}

export class ValueTypeCensus {
	private readonly counts: Count[] = Array.from(guestOperations, () =>
		({ sites: 0, inputs: 0, knownInputs: 0, outputs: 0, knownOutputs: 0, pairs: 0, directNumericSites: 0 }));

	private readonly homes = { omitted: 0, single: 0, pair: 0, words: 0 };
	private readonly unknownReads = { total: 0, fromField: 0, possiblyFromField: 0 };
	private readonly callerRoots = { sites: 0, roots: 0, tuples: 0 };

	// Count tracked scalar reads and logical definitions, not reserved call
	// scratch lanes. Open result lists do not have a static element count.
	readonly observe: SsaValueTypeObserver = {
		values: (rows, { types, instrUses, instrDefs, operand, useType, ssa }, frame) => {
			const origins = ssa === undefined ? undefined : fieldReadOrigins(rows, ssa);
			for (const width of frame.widths) {
				if (width === WordValueWidth.NoWord) this.homes.omitted++;
				else if (width === WordValueWidth.Single) this.homes.single++;
				else this.homes.pair++;
			}
			this.homes.words += frame.wordCount;
			for (let i = 0; i < rows.length; ++i) {
				const row = rows[i];
				const count = this.counts[row.op - CallOperation.ReadLink];
				count.sites++;
				if (selectWordNumericOperation(row.op, operand(i, 'b'), operand(i, 'c'))) count.directNumericSites++;
				for (const use of instrUses[i] ?? []) {
					count.inputs++;
					if (wordValueWidth(useType(i, use.valueId)) !== WordValueWidth.Pair) ++count.knownInputs;
					else {
						++this.unknownReads.total;
						const origin = origins![use.valueId];
						if (origin === ReadOrigin.Field) ++this.unknownReads.fromField;
						else if (origin & ReadOrigin.Field) ++this.unknownReads.possiblyFromField;
					}
				}
				const resultEnd = row.op === CallOperation.Call ? row.a + decodeValueCount(row.c, 0) : Infinity;
				for (const def of instrDefs[i] ?? []) {
					if (def.reg >= resultEnd) continue;
					count.outputs++;
					const width = wordValueWidth(types[def.valueId]);
					count.pairs += +(width === WordValueWidth.Pair);
					count.knownOutputs += +(width !== WordValueWidth.Pair);
				}
			}
		},
		roots: callRoots => {
			this.callerRoots.sites += callRoots.size;
			for (const { roots, tuples } of callRoots.values()) {
				this.callerRoots.roots += roots.length;
				if (tuples !== undefined) this.callerRoots.tuples += tuples.length;
			}
		},
	};

	print(domain: 'cart' | 'system'): void {
		const operations = Object.fromEntries(this.counts.flatMap((count, i) =>
			count.sites === 0 ? [] : [[guestOperations[i], count]]));
		process.stderr.write(`VALUE_TYPE_CENSUS ${JSON.stringify({ domain, homes: this.homes, callerRoots: this.callerRoots, unknownReads: this.unknownReads, operations })}\n`);
	}
}
