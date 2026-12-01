import { BLUA32_STRING_RECORD_ALIGNMENT_SHIFT } from '../../../../machine/ts/spec/blua32/image_format';
import { MAX_DISPLACED_MEMORY_WORD_OFFSET, ValueMoveKind } from '../../../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind, VALUE_MEMORY_TAG_OFFSET } from '../../../../machine/ts/spec/blua32/memory_access_kind';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { ValueTag } from '../../../../machine/ts/spec/blua32/value_tag';
import { GC_BLACK_HEADER_MASK, STOCK_HASH_CENSUS_LIMIT, StockTableField } from '../../firmware/stock_object_layout';
import { integerConstant } from '../number';
import { applyInstructionExpansions } from './control_flow';
import { CallOperation, TableOperation, ValueOperation } from './ir_opcode';
import type { Instruction, InstructionSet, OptimizationLevel } from './optimizer';
import { SsaValueType } from './optimizer/value_types';
import type { ProgramConstant } from './program';
import type { TableAccessPlan, TableOperand } from './table_operations';
import { emitOverwriteBarrier } from './table_store_barrier';
import { controlInstruction, emitOperand } from './window_instructions';

type TableAccessContext = {
	plans: ReadonlyMap<number, TableAccessPlan>;
	maxStack: number;
	optLevel: OptimizationLevel;
	constIndex: (value: ProgramConstant) => number;
};

const referenceTypes = SsaValueType.String | SsaValueType.Table | SsaValueType.Closure | SsaValueType.Thread | SsaValueType.Record | SsaValueType.Array;

/** Lower the stock firmware's own-hit contract before call ABI and word
 * allocation. The CPU sees only ordinary word operations. Missing keys,
 * hash collisions, erasure and required barriers retain the BIOS operation. */
export function lowerTableAccesses(set: InstructionSet, context: TableAccessContext): InstructionSet & { maxStack: number } {
	const expansions = new Map<Instruction, Instruction[]>();
	let maxStack = context.maxStack;
	for (let pc = 0; pc < set.instructions.length; ++pc) {
		const row = set.instructions[pc];
		if (row.op < TableOperation.Get || row.op > TableOperation.SetField) continue;
		const plan = context.plans.get(pc)!;
		const { read, receiver, receiverType, keyType, valueType, freshStore, freshReceiver,
			arrayCapacity, literalSequence, stringKey, inline } = plan;
		const keyOperand = plan.key.kind === 'register' ? plan.key.register : plan.key.kind === 'constant' ? -1 - plan.key.index : 0;
		const freshArray = !read && !!freshReceiver && keyType === SsaValueType.Integer;
		const freshString = !read && !!freshReceiver && typeof stringKey === 'string';
		const words: Instruction[] = [];
		const base = context.maxStack;
		// Word temporaries never share a logical home with the cold call's
		// language-value tuple. Otherwise every address acquires a tag lane.
		const callBase = context.optLevel === 3 ? base + 14 : base;
		const misses: Instruction[] = [], exits: Instruction[] = [];
		const emit = (op: OpCode, a: number, b: number, c = 0): Instruction => {
			const instruction = controlInstruction(row, op, a, b, c);
			words.push(instruction);
			return instruction;
		};
		const pairResult = (payload: number, tag: number): void => {
			words.push({ ...controlInstruction(row, OpCode.MOV, row.a, payload, tag), op: ValueOperation.FromWords,
				rkMask: 0, valueResultType: plan.resultType === SsaValueType.Any ? undefined : plan.resultType });
		};
		const emitArgument = (destination: number, operand: TableOperand): void => {
			if (operand.kind === 'integer') emit(OpCode.KSMI, destination, operand.word);
			else emitOperand(words, row, destination, operand.kind === 'register' ? operand.register : -1 - operand.index);
		};
		const immediate = (value: number) => -1 - context.constIndex(integerConstant(value));
		const branch = (op: OpCode, when: boolean, left: number, right: number, targets: Instruction[]) => {
			emit(op, +when, left, right);
			targets.push(emit(OpCode.JMP, 0, 0));
		};
		const patch = (targets: Instruction[]) => { for (const target of targets) target.target = words.length; };
		const load = (destination: number, address: number, kind: MemoryAccessKind, offset = 0) => {
			emit(OpCode.LOAD_MEM_D, destination, address, kind).disp = offset;
		};
		const store = (source: number, address: number, kind: MemoryAccessKind, offset = 0) => {
			emit(OpCode.STORE_MEM_D, source, address, kind).disp = offset;
		};
		const fixed = plan.fixedSlot;
		if (fixed !== undefined) {
			// Location and presence survive joins independently of the value
			// tag. A mixed-tag slot still needs only its payload and tag loads.
			const record = receiver, storage = base + 6, value = base + 11, tag = base + 12, address = base + 8, input = base + 13;
			const offset = fixed.index + (fixed.kind === 'hash' ? fixed.capacity : 0);
			const access = (op: OpCode.LOAD_MEM_D | OpCode.STORE_MEM_D, data: number, kind: MemoryAccessKind, bytes: number) => {
				const displaced = (bytes & 3) === 0 && (bytes >>> 2) <= MAX_DISPLACED_MEMORY_WORD_OFFSET;
				if (!displaced) emit(OpCode.ADD, address, storage, immediate(bytes));
				const instruction = emit(op, data, displaced ? storage : address, kind);
				instruction.disp = displaced ? bytes >>> 2 : 0;
				return instruction;
			};
			const tagOffset = (fixed.kind === 'array' ? 4 : 9) * fixed.capacity + fixed.index;
			if (read && row.softwarePairSelection === VALUE_MEMORY_TAG_OFFSET && fixed.valueTag !== undefined)
				emit(OpCode.KSMI, row.a, fixed.valueTag);
			else if (read && (fixed.valueTag === ValueTag.True || fixed.valueTag === ValueTag.False))
				emit(row.softwarePairSelection === 0 ? OpCode.K0 : fixed.valueTag === ValueTag.True ? OpCode.KTRUE : OpCode.KFALSE, row.a, 0);
			else {
				load(storage, record, MemoryAccessKind.Word,
					(fixed.kind === 'array' ? StockTableField.ArrayStorage : StockTableField.HashStorage) >>> 2);
				if (read) {
					if (row.softwarePairSelection === VALUE_MEMORY_TAG_OFFSET)
						access(OpCode.LOAD_MEM_D, row.a, MemoryAccessKind.U8, tagOffset);
					else if (row.softwarePairSelection === 0 || fixed.valueTag === ValueTag.Integer)
						access(OpCode.LOAD_MEM_D, row.a, MemoryAccessKind.Word, offset * 4);
					else {
						access(OpCode.LOAD_MEM_D, value, MemoryAccessKind.Word, offset * 4);
						if (fixed.valueTag === undefined) {
							access(OpCode.LOAD_MEM_D, tag, MemoryAccessKind.U8, tagOffset);
							pairResult(value, tag);
						} else words.push({ ...controlInstruction(row, OpCode.MOV, row.a, value, fixed.valueTag),
							op: ValueOperation.FromPayload, rkMask: 0 });
					}
				} else {
					const boolean = fixed.valueTag === ValueTag.True || fixed.valueTag === ValueTag.False;
					let source = row.c >= 0 ? row.c : input;
					if (boolean) {
						source = value;
						emit(OpCode.K0, source, 0);
					} else {
						if (row.c < 0) emitOperand(words, row, source, row.c);
						if (fixed.valueTag === undefined) {
							if (fixed.storeTag) emit(OpCode.MOV, tag, source, ValueMoveKind.Tag);
							emit(OpCode.MOV, value, source, ValueMoveKind.Payload);
							source = value;
						}
					}
					access(OpCode.STORE_MEM_D, source, MemoryAccessKind.Word, offset * 4);
					if (fixed.storeTag) {
						if (fixed.valueTag !== undefined) emit(OpCode.KSMI, tag, fixed.valueTag);
						access(OpCode.STORE_MEM_D, tag, MemoryAccessKind.U8, tagOffset);
					}
					if (fixed.lengthAfter !== undefined) {
						emit(OpCode.KSMI, value, fixed.lengthAfter);
						store(value, record, MemoryAccessKind.Word, StockTableField.LengthHint >>> 2);
					} else if (fixed.checkLength) {
						load(value, record, MemoryAccessKind.Word, StockTableField.LengthHint >>> 2);
						branch(OpCode.IEQ, false, value, immediate(fixed.index), exits);
						emit(OpCode.KSMI, value, fixed.index + 1);
						store(value, record, MemoryAccessKind.Word, StockTableField.LengthHint >>> 2);
					}
				}
			}
			patch(exits);
			Object.assign(words[0], { statementRange: row.statementRange, resumeRange: row.resumeRange, resumeId: row.resumeId });
			expansions.set(row, words);
			maxStack = Math.max(maxStack, base + 14);
			continue;
		}
		if (inline) {
			const record = base, keyValue = base + 1, keyWord = base + 2, keyTag = base + 3;
			const prior = base + 4, count = base + 5, storage = base + 6, slot = base + 7;
			const payloadAddress = base + 8, tagAddress = base + 9, scratch = base + 10;
			const valueWord = base + 11, valueTag = base + 12;
			if (receiverType !== SsaValueType.Table) {
				emit(OpCode.MOV, scratch, receiver, ValueMoveKind.Tag);
				branch(OpCode.IEQ, false, scratch, immediate(ValueTag.Table), misses);
			}
			emit(OpCode.MOV, record, receiver, ValueMoveKind.Payload);
			if (plan.key.kind === 'integer') emit(OpCode.KSMI, keyWord, plan.key.word);
			else {
				const source = keyOperand >= 0 ? keyOperand : keyValue;
				if (keyOperand < 0) emitOperand(words, row, source, keyOperand);
				emit(OpCode.MOV, keyWord, source, ValueMoveKind.Payload);
				if (keyType !== SsaValueType.Integer && keyType !== SsaValueType.String)
					emit(OpCode.MOV, keyTag, source, ValueMoveKind.Tag);
			}
			if (!read) {
				const source = row.c >= 0 ? row.c : base + 13;
				if (row.c < 0) emitOperand(words, row, source, row.c);
				emit(OpCode.MOV, valueTag, source, ValueMoveKind.Tag);
				emit(OpCode.MOV, valueWord, source, ValueMoveKind.Payload);
				if ((valueType & SsaValueType.Nil) !== 0 && !freshArray)
					branch(OpCode.IEQ, true, valueTag, immediate(ValueTag.Nil), misses);
			}
			const finish = (array: boolean) => {
				if (read) {
					if (row.softwarePairSelection !== VALUE_MEMORY_TAG_OFFSET) load(valueWord, payloadAddress, MemoryAccessKind.Word);
					if (row.softwarePairSelection === undefined) pairResult(valueWord, prior);
					else emit(OpCode.MOV, row.a, row.softwarePairSelection === 0 ? valueWord : prior);
				} else {
					if (!row.scalarLiteralList && (valueType & referenceTypes) !== 0)
						emitOverwriteBarrier(words, row, misses, record, valueTag, scratch,
							(valueType & ~referenceTypes) !== 0, immediate(ValueTag.Float), immediate(GC_BLACK_HEADER_MASK), immediate(ValueTag.Array), immediate(ValueTag.CodeFunction));
					store(valueWord, payloadAddress, MemoryAccessKind.Word);
					store(valueTag, tagAddress, MemoryAccessKind.U8);
					if (array && !literalSequence) {
						load(scratch, record, MemoryAccessKind.Word, StockTableField.LengthHint >>> 2);
						const nil: Instruction[] = [];
						if (freshArray && (valueType & SsaValueType.Nil) !== 0)
							branch(OpCode.IEQ, true, valueTag, immediate(ValueTag.Nil), nil);
						branch(OpCode.IEQ, false, slot, scratch, exits);
						store(keyWord, record, MemoryAccessKind.Word, StockTableField.LengthHint >>> 2);
						if (nil.length !== 0) {
							exits.push(emit(OpCode.JMP, 0, 0));
							patch(nil);
							branch(OpCode.IEQ, false, keyWord, scratch, exits);
							store(slot, record, MemoryAccessKind.Word, StockTableField.LengthHint >>> 2);
						}
					}
				}
				exits.push(emit(OpCode.JMP, 0, 0));
			};
			const array = () => {
				if (arrayCapacity === undefined) load(count, record, MemoryAccessKind.Word, StockTableField.ArrayCapacity >>> 2);
				else emit(OpCode.KSMI, count, arrayCapacity);
				emit(OpCode.SUB, slot, keyWord, immediate(1));
				// Unsigned bounds also reject zero and negative integer keys.
				if (arrayCapacity === undefined) branch(OpCode.LTU, false, slot, count, misses);
				load(storage, record, MemoryAccessKind.Word, StockTableField.ArrayStorage >>> 2);
				emit(OpCode.SHL, scratch, count, immediate(2));
				emit(OpCode.ADD, tagAddress, storage, scratch);
				emit(OpCode.ADD, tagAddress, tagAddress, slot);
				if (!freshArray) {
					load(prior, tagAddress, MemoryAccessKind.U8);
					branch(OpCode.IEQ, true, prior, immediate(ValueTag.Nil), misses);
				}
				emit(OpCode.SHL, scratch, slot, immediate(2));
				emit(OpCode.ADD, payloadAddress, storage, scratch);
				finish(true);
			};
			const hash = () => {
				if (freshStore === undefined) {
					load(count, record, MemoryAccessKind.Word, StockTableField.HashCapacity >>> 2);
					branch(OpCode.IEQ, true, count, immediate(0), misses);
				} else emit(OpCode.KSMI, count, freshStore.hashCapacity);
				load(storage, record, MemoryAccessKind.Word, StockTableField.HashStorage >>> 2);
				emit(OpCode.SHR, slot, keyWord, immediate(BLUA32_STRING_RECORD_ALIGNMENT_SHIFT));
				emit(OpCode.SUB, scratch, count, immediate(1));
				emit(OpCode.BAND, slot, slot, scratch);
				emit(OpCode.SHL, scratch, count, immediate(3));
				emit(OpCode.ADD, tagAddress, storage, scratch);
				emit(OpCode.ADD, tagAddress, tagAddress, slot);
				load(prior, tagAddress, MemoryAccessKind.U8);
				emit(OpCode.SHL, scratch, slot, immediate(2));
				emit(OpCode.ADD, payloadAddress, storage, scratch);
				const empty: Instruction[] = [];
				if (freshString) branch(OpCode.IEQ, true, prior, immediate(ValueTag.Nil), empty);
				branch(OpCode.IEQ, false, prior, immediate(ValueTag.String), misses);
				load(scratch, payloadAddress, MemoryAccessKind.Word);
				branch(OpCode.IEQ, false, scratch, keyWord, misses);
				emit(OpCode.ADD, tagAddress, tagAddress, count);
				load(prior, tagAddress, MemoryAccessKind.U8);
				branch(OpCode.IEQ, true, prior, immediate(ValueTag.Nil), misses);
				branch(OpCode.IEQ, true, prior, immediate(ValueTag.DeadKey), misses);
				emit(OpCode.SHL, scratch, count, immediate(2));
				emit(OpCode.ADD, payloadAddress, payloadAddress, scratch);
				finish(false);
				if (empty.length !== 0) {
					patch(empty);
					// Empty-home insertion preserves the chain and free cursor.
					// Larger hashes also own census words; keep that path in BIOS.
					branch(OpCode.LEU, false, count, immediate(STOCK_HASH_CENSUS_LIMIT), misses);
					emit(OpCode.ADD, scratch, tagAddress, count);
					load(prior, scratch, MemoryAccessKind.U8);
					branch(OpCode.IEQ, false, prior, immediate(ValueTag.Nil), misses);
					// The String key is a new GC edge even for an Integer value.
					// Fresh syntax alone does not prove the owner is still white.
					load(scratch, record, MemoryAccessKind.Word, StockTableField.Kind >>> 2);
					emit(OpCode.BAND, scratch, scratch, immediate(GC_BLACK_HEADER_MASK));
					branch(OpCode.IEQ, true, scratch, immediate(GC_BLACK_HEADER_MASK), misses);
					store(keyWord, payloadAddress, MemoryAccessKind.Word);
					emit(OpCode.KSMI, scratch, ValueTag.String);
					store(scratch, tagAddress, MemoryAccessKind.U8);
					emit(OpCode.ADD, tagAddress, tagAddress, count);
					emit(OpCode.SHL, scratch, count, immediate(2));
					emit(OpCode.ADD, payloadAddress, payloadAddress, scratch);
					store(valueWord, payloadAddress, MemoryAccessKind.Word);
					store(valueTag, tagAddress, MemoryAccessKind.U8);
					if (stringKey === '__newindex') {
						emit(OpCode.ADD, scratch, record, immediate(StockTableField.NewIndexAbsent));
						emit(OpCode.K0, prior, 0);
						store(prior, scratch, MemoryAccessKind.U8);
					}
					exits.push(emit(OpCode.JMP, 0, 0));
				}
			};
			if (keyType === SsaValueType.Integer) array();
			else if (keyType === SsaValueType.String) hash();
			else {
				const arrays: Instruction[] = [], hashes: Instruction[] = [];
				if ((keyType & SsaValueType.Integer) !== 0) branch(OpCode.IEQ, true, keyTag, immediate(ValueTag.Integer), arrays);
				if ((keyType & SsaValueType.String) !== 0) branch(OpCode.IEQ, true, keyTag, immediate(ValueTag.String), hashes);
				misses.push(emit(OpCode.JMP, 0, 0));
				if (arrays.length !== 0) { patch(arrays); array(); }
				if (hashes.length !== 0) { patch(hashes); hash(); }
			}
			maxStack = Math.max(maxStack, base + 14);
		}
		patch(misses);
		if (plan.mayCall) {
			const fallback = plan.fallback;
			if (fallback.target === undefined) throw new Error('Table access requires a linked BIOS table entry.');
			words.push({ ...controlInstruction(row, OpCode.LOADK, callBase, 0), symbolicReloc: fallback.target });
			for (let index = 0; index < fallback.operands.length; ++index)
				emitArgument(callBase + index + 1, fallback.operands[index]);
			words.push({ ...controlInstruction(row, OpCode.MOV, callBase, 0), op: CallOperation.Call,
				b: fallback.operands.length + 1, c: fallback.resultCount + 1, callResultTypes: fallback.resultTypes });
			if (read && row.softwarePairSelection === undefined && plan.resultType !== SsaValueType.Any) {
				// A proved result is an explicit value construction, not a
				// narrowed copy that copy propagation could silently erase.
				emit(OpCode.MOV, base + 11, callBase, ValueMoveKind.Payload);
				emit(OpCode.MOV, base + 12, callBase, ValueMoveKind.Tag);
				pairResult(base + 11, base + 12);
				maxStack = Math.max(maxStack, base + 14);
			} else if (read) emit(OpCode.MOV, row.a, callBase, row.softwarePairSelection === undefined ? ValueMoveKind.Copy
				: row.softwarePairSelection === 0 ? ValueMoveKind.Payload : ValueMoveKind.Tag);
			maxStack = Math.max(maxStack, callBase + fallback.operands.length + 1);
		}
		patch(exits);
		// Keep authored locations at the operation's entrance. The source
		// range of every expanded instruction is supplied by the remapper.
		Object.assign(words[0], { statementRange: row.statementRange, resumeRange: row.resumeRange, resumeId: row.resumeId });
		expansions.set(row, words);
	}
	if (expansions.size === 0) return { ...set, maxStack };
	return { ...applyInstructionExpansions(set.instructions, set.ranges, undefined, expansions), maxStack };
}
