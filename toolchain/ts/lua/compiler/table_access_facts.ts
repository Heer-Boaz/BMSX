import { ValueMoveKind } from '../../../../machine/ts/spec/blua32/instruction_format';
import { MEMORY_ACCESS_KIND_BYTE_SIZES, VALUE_MEMORY_SIZE } from '../../../../machine/ts/spec/blua32/memory_access_kind';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { ValueTag } from '../../../../machine/ts/spec/blua32/value_tag';
import { numberConstantInteger } from '../number';
import { buildBasicBlocks } from './control_flow';
import { CallOperation, MemoryOperation, TableOperation } from './ir_opcode';
import { constantValueTag, type ProgramConstant } from './program';
import type { Instruction, OptimizationContext } from './optimizer';
import { computeMaxRegister, createsTable } from './optimizer/instructions';
import { visitInstructionDefs, visitInstructionOpenUpvalueRegisters, visitInstructionUses } from './optimizer/liveness';
import { replacesSupervisorContext, SsaValueType, type inferSsaValueTypes } from './optimizer/value_types';
import { constPoolValueForOptimization, loadKConstValueForOptimization, readImmediateValue } from './optimizer/values';

export type FixedTableSlot = {
	kind: 'array' | 'hash';
	index: number;
	capacity: number;
	valueTag: ValueTag;
	storeTag?: true;
	lengthAfter?: number;
};

type LocalTable = {
	escaped: boolean;
	arrayCapacity: number;
	hashCapacity: number;
	length: number;
	elements: Map<number, ValueTag>;
	fields: Map<string, ValueTag>;
};

export type FreshTableStore = { arrayCapacity: number; hashCapacity: number };

type Scan = {
	tables: (LocalTable | undefined)[];
	constants: (ProgramConstant | undefined)[];
	tags: (ValueTag | undefined)[];
	storageExtents: (number | undefined)[];
	subject: number;
};

function observeUse(state: Scan, register: number): void {
	if (register === state.subject) {
		state.subject = -1;
		return;
	}
	const table = state.tables[register];
	if (table !== undefined) table.escaped = true;
}

function redefine(state: Scan, register: number): void {
	state.tables[register] = undefined;
	state.constants[register] = undefined;
	state.tags[register] = undefined;
	state.storageExtents[register] = undefined;
}

function markCaptured(captured: Uint8Array, register: number): void { captured[register] = 1; }

function integer(value: ProgramConstant | undefined): number | undefined {
	if (value === null || typeof value !== 'object') return;
	const result = numberConstantInteger(value);
	return result === null ? undefined : result;
}

function typeTag(type: SsaValueType): ValueTag | undefined {
	switch (type) {
		case SsaValueType.Nil: return ValueTag.Nil;
		case SsaValueType.Integer: return ValueTag.Integer;
		case SsaValueType.Float: return ValueTag.Float;
		case SsaValueType.String: return ValueTag.String;
		case SsaValueType.Table: return ValueTag.Table;
		case SsaValueType.Closure: return ValueTag.Closure;
		case SsaValueType.Thread: return ValueTag.Thread;
		case SsaValueType.CodeFunction: return ValueTag.CodeFunction;
	}
}

/** Prove reserved capacity and slots while a constructor remains private in one basic block.
 * Local copies share the same object fact. Calls, captures, pointer exposure,
 * unknown keys and structural writes end the proof; no fact crosses a join or
 * a back edge. String identities are bound at image installation, so only a
 * one-slot hash has a compile-time slot independent of its interned address. */
export function proveTableAccesses(instructions: readonly Instruction[], types: ReturnType<typeof inferSsaValueTypes>,
	context: OptimizationContext, storageExtents: ReadonlyMap<number, number>) {
	const fixed = new Map<number, FixedTableSlot>();
	const freshStores = new Map<number, FreshTableStore>();
	const result = { fixedSlots: fixed, freshStores };
	if (!instructions.some(createsTable)) return result;
	const maxRegister = computeMaxRegister(instructions);
	const captured = new Uint8Array(maxRegister + 1);
	for (const row of instructions) {
		if (row.unknownFunctionBinding || row.op === OpCode.JAL || row.op === OpCode.JREG
			|| row.op === OpCode.MOV && (row.c === ValueMoveKind.SetBase || row.c === ValueMoveKind.AddBase || row.c === ValueMoveKind.WriteIndexed)) return result;
		visitInstructionOpenUpvalueRegisters(row, maxRegister, context.getClosureUpvalues, captured, markCaptured);
	}
	const state: Scan = { tables: new Array(maxRegister + 1), constants: new Array(maxRegister + 1),
		tags: new Array(maxRegister + 1), storageExtents: new Array(maxRegister + 1), subject: -1 };
	const constant = (operand: number) => operand < 0
		? constPoolValueForOptimization(context, -1 - operand)?.value : state.constants[operand];
	for (const { start, end } of buildBasicBlocks(instructions)) {
		state.tables.fill(undefined);
		state.constants.fill(undefined);
		state.tags.fill(undefined);
		state.storageExtents.fill(undefined);
		for (let pc = start; pc < end; ++pc) {
			const row = instructions[pc];
			const { op, a, b, c } = row;
			const copy = op === OpCode.MOV && c === ValueMoveKind.Copy;
			const read = op === TableOperation.Get || op === TableOperation.GetInteger || op === TableOperation.GetField;
			const write = op === TableOperation.Set || op === TableOperation.SetInteger || op === TableOperation.SetField;
			const subject = copy || read ? b : write ? a : -1;
			const table = subject < 0 ? undefined : state.tables[subject];
			const copiedConstant = copy ? state.constants[b] : undefined;
			const copiedExtent = copy ? state.storageExtents[b] : undefined;
			let resultTag = copy ? state.tags[b] : undefined;
			const arrayCapacity = createsTable(row) ? integer(state.constants[a + 1]) : undefined;
			const hashSize = createsTable(row) ? integer(state.constants[a + 2]) : undefined;
			state.subject = subject;
			visitInstructionUses(row, maxRegister, context.getClosureUpvalues, state, observeUse);
			// System programs can reconstruct aliases from the public heap
			// records. A raw store is disjoint only within a declared static
			// object; an arbitrary word address is not an ownership proof.
			const storeBytes = op === OpCode.STORE_MEM || op === OpCode.STORE_MEM_D ? MEMORY_ACCESS_KIND_BYTE_SIZES[c]
				: op === OpCode.STORE_MEM_WORDS || op === OpCode.STORE_MEM_WORDS_D ? c * 4
					: op === MemoryOperation.CopyPair || op === OpCode.STORE_PAIR ? VALUE_MEMORY_SIZE : undefined;
			if (storeBytes !== undefined) {
				const destination = op === MemoryOperation.CopyPair ? a : b;
				const extent = destination < 0 ? storageExtents.get(-1 - destination) : state.storageExtents[destination];
				const offset = (row.disp ?? 0) * 4;
				if (extent === undefined || offset < 0 || offset + storeBytes > extent) state.tables.fill(undefined);
			}
			if ((read || write) && (table === undefined || table.escaped)) state.tables.fill(undefined);
			if (table !== undefined && !table.escaped) {
				if (copy) {
					if (captured[a] !== 0) table.escaped = true;
				} else {
					const key = read ? c : b;
					const keyValue = op === TableOperation.GetField || op === TableOperation.SetField
						? context.constPool[key] : op === TableOperation.GetInteger || op === TableOperation.SetInteger
							? undefined : constant(key);
					const index = op === TableOperation.GetInteger || op === TableOperation.SetInteger ? key : integer(keyValue);
					const array = index !== undefined && index > 0 && index <= table.arrayCapacity;
					const hash = typeof keyValue === 'string' && (table.fields.has(keyValue) || table.fields.size < table.hashCapacity);
					const prior = array ? table.elements.get(index!) : hash ? table.fields.get(keyValue as string) : undefined;
					if (read) {
						if (prior !== undefined && (array || table.hashCapacity === 1)) {
							fixed.set(pc, { kind: array ? 'array' : 'hash', index: array ? index! - 1 : 0,
								capacity: array ? table.arrayCapacity : 1, valueTag: prior });
							resultTag = row.softwarePairSelection === undefined ? prior : ValueTag.Integer;
						}
					} else {
						const value = constant(c);
						const tag = value !== undefined ? constantValueTag(value)
							: c >= 0 && state.tags[c] !== undefined ? state.tags[c] : typeTag(types.operand(pc, 'c'));
						if ((!array && !hash) || tag === undefined || tag === ValueTag.Nil || (row.fieldGrowthSlots ?? 0) !== 0) {
							table.escaped = true;
						} else {
							// Every alias is still local, no call has observed the
							// receiver, and the reserved lane covers this insertion.
							// The slot may be dynamic, but no metatable can intervene.
							freshStores.set(pc, table);
							// An own scalar overwrite has no collector edge. Array
							// holes also have no key edge and this owner has no meta.
							if (tag <= ValueTag.Float && (array || table.hashCapacity === 1 && prior !== undefined)) {
								fixed.set(pc, { kind: array ? 'array' : 'hash', index: array ? index! - 1 : 0,
									capacity: array ? table.arrayCapacity : 1, valueTag: tag,
									storeTag: tag !== prior ? true : undefined,
									lengthAfter: array && index! - 1 === table.length ? index : undefined });
							}
							if (array) {
								table.elements.set(index!, tag);
								if (index! - 1 === table.length) table.length = index!;
							} else {
								table.fields.set(keyValue as string, tag);
							}
						}
					}
				}
			}
			if (op === CallOperation.Call || op === OpCode.SVC || op === OpCode.MTC0) state.tables.fill(undefined);
			if (replacesSupervisorContext(row)) {
				state.constants.fill(undefined);
				state.tags.fill(undefined);
				state.storageExtents.fill(undefined);
			}
			visitInstructionDefs(row, maxRegister, state, redefine);
			if (captured[a] !== 0 || context.closureWrittenRegisters.has(a)) continue;
			if (arrayCapacity !== undefined && hashSize !== undefined && arrayCapacity >= 0 && hashSize >= 0) {
				let hashCapacity = hashSize === 0 ? 0 : 1;
				while (hashCapacity < hashSize) hashCapacity *= 2;
				state.tables[a] = { escaped: false, arrayCapacity, hashCapacity, length: 0, elements: new Map(), fields: new Map() };
			} else if (copy) {
				state.tables[a] = table;
				state.constants[a] = copiedConstant;
				state.tags[a] = resultTag;
				state.storageExtents[a] = copiedExtent;
			} else if (read) state.tags[a] = resultTag;
			else {
				if (op === OpCode.LOADK && row.symbolicReloc === undefined)
					state.storageExtents[a] = storageExtents.get(b);
				const value = op === OpCode.LOADK ? loadKConstValueForOptimization(row, context)?.value : readImmediateValue(row);
				if (value !== undefined) {
					state.constants[a] = value;
					state.tags[a] = constantValueTag(value);
				}
			}
		}
	}
	return result;
}
