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
import { SsaValueType, type inferSsaValueTypes } from './optimizer/value_types';
import type { ProgramConstant } from './program';
import type { ProgramCodeFunctionTarget } from './program_object';
import type { FixedTableSlot, FreshTableStore } from './table_access_facts';
import { emitOverwriteBarrier } from './table_store_barrier';
import { controlInstruction, emitOperand } from './window_instructions';

type TableAccessContext = {
	types: ReturnType<typeof inferSsaValueTypes> | undefined;
	constants: readonly ProgramConstant[];
	maxStack: number;
	optLevel: OptimizationLevel;
	indexTable: ProgramCodeFunctionTarget | undefined;
	assignment: ProgramCodeFunctionTarget | undefined;
	constIndex: (value: ProgramConstant) => number;
	fixedSlots?: ReadonlyMap<number, FixedTableSlot>;
	freshStores?: ReadonlyMap<number, FreshTableStore>;
};

const referenceTypes = SsaValueType.String | SsaValueType.Table | SsaValueType.Closure | SsaValueType.Thread;

/** Lower the stock firmware's own-hit contract before call ABI and word
 * allocation. The CPU sees only ordinary word operations. Missing keys,
 * hash collisions, erasure and required barriers retain the BIOS operation. */
export function lowerTableAccesses(set: InstructionSet, context: TableAccessContext): InstructionSet & { maxStack: number } {
	const expansions = new Map<Instruction, Instruction[]>();
	let maxStack = context.maxStack;
	for (let pc = 0; pc < set.instructions.length; ++pc) {
		const row = set.instructions[pc];
		if (row.op < TableOperation.Get || row.op > TableOperation.SetField) continue;
		const read = row.op === TableOperation.Get || row.op === TableOperation.GetInteger || row.op === TableOperation.GetField;
		const integerKey = row.op === TableOperation.GetInteger || row.op === TableOperation.SetInteger;
		const fieldKey = row.op === TableOperation.GetField || row.op === TableOperation.SetField;
		const receiver = read ? row.b : row.a;
		const key = read ? row.c : row.b;
		const keyOperand = fieldKey ? -1 - key : key;
		const type = (field: 'a' | 'b' | 'c'): SsaValueType => {
			const types = context.types;
			if (types === undefined) return SsaValueType.Any;
			if (field !== 'a') return types.operand(pc, field);
			const use = types.instrUses[pc]?.find(use => use.field === field);
			return use === undefined ? SsaValueType.Any : types.useType(pc, use.valueId);
		};
		const receiverType = type(read ? 'b' : 'a');
		const keyType = integerKey ? SsaValueType.Integer : fieldKey ? SsaValueType.String : type(read ? 'c' : 'b');
		const valueType = read ? SsaValueType.Any : type('c');
		const freshStore = context.freshStores?.get(pc);
		const freshReceiver = row.freshReceiver || freshStore !== undefined;
		const freshArray = !read && !!freshReceiver && keyType === SsaValueType.Integer;
		// The constructor owns a pure list's complete, reserved array lane.
		// Its keys are the authored sequence, including the literal ROM loop.
		const arrayCapacity = freshArray ? row.literalArrayCapacity ?? freshStore?.arrayCapacity : undefined;
		const literalSequence = arrayCapacity !== undefined
			&& (row.literalKeyLane === 'sequence' || row.literalKeyLane === 'denseSequence');
		const stringKey = !integerKey && keyOperand < 0 ? context.constants[-1 - keyOperand] : undefined;
		const freshString = !read && !!freshReceiver && typeof stringKey === 'string';
		const inline = context.optLevel === 3 && (receiverType & SsaValueType.Table) !== 0
			&& (keyType & (SsaValueType.Integer | SsaValueType.String)) !== 0
			&& (read || valueType !== SsaValueType.Nil || freshArray);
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
		const fixed = context.fixedSlots?.get(pc);
		if (fixed !== undefined) {
			// A local constructor proof owns the backing and exact value tag.
			// Scalar writes also carry the statically computed length frontier.
			const record = receiver, storage = base + 6, value = base + 11, address = base + 8, input = base + 13;
			const offset = fixed.index + (fixed.kind === 'hash' ? fixed.capacity : 0);
			const access = (op: OpCode.LOAD_MEM_D | OpCode.STORE_MEM_D, data: number, kind: MemoryAccessKind, bytes: number) => {
				if ((bytes & 3) === 0 && (bytes >>> 2) <= MAX_DISPLACED_MEMORY_WORD_OFFSET)
					emit(op, data, storage, kind).disp = bytes >>> 2;
				else {
					emit(OpCode.ADD, address, storage, immediate(bytes));
					emit(op, data, address, kind).disp = 0;
				}
			};
			if (read && row.softwarePairSelection === VALUE_MEMORY_TAG_OFFSET) emit(OpCode.KSMI, row.a, fixed.valueTag);
			else if (read && (fixed.valueTag === ValueTag.True || fixed.valueTag === ValueTag.False))
				emit(row.softwarePairSelection === 0 ? OpCode.K0 : fixed.valueTag === ValueTag.True ? OpCode.KTRUE : OpCode.KFALSE, row.a, 0);
			else {
				load(storage, record, MemoryAccessKind.Word,
					(fixed.kind === 'array' ? StockTableField.ArrayStorage : StockTableField.HashStorage) >>> 2);
				if (read) {
					if (row.softwarePairSelection === 0 || fixed.valueTag === ValueTag.Integer)
						access(OpCode.LOAD_MEM_D, row.a, MemoryAccessKind.Word, offset * 4);
					else {
						access(OpCode.LOAD_MEM_D, value, MemoryAccessKind.Word, offset * 4);
						words.push({ ...controlInstruction(row, OpCode.MOV, row.a, value, fixed.valueTag),
							op: ValueOperation.FromPayload, rkMask: 0 });
					}
				} else {
					const boolean = fixed.valueTag === ValueTag.True || fixed.valueTag === ValueTag.False;
					const source = boolean ? value : row.c >= 0 ? row.c : input;
					if (boolean) emit(OpCode.K0, source, 0);
					else if (row.c < 0) emitOperand(words, row, source, row.c);
					access(OpCode.STORE_MEM_D, source, MemoryAccessKind.Word, offset * 4);
					if (fixed.storeTag) {
						emit(OpCode.KSMI, value, fixed.valueTag);
						access(OpCode.STORE_MEM_D, value, MemoryAccessKind.U8,
							(fixed.kind === 'array' ? 4 : 9) * fixed.capacity + fixed.index);
					}
					if (fixed.lengthAfter !== undefined) {
						emit(OpCode.KSMI, value, fixed.lengthAfter);
						store(value, record, MemoryAccessKind.Word, StockTableField.LengthHint >>> 2);
					}
				}
			}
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
			if (integerKey) emit(OpCode.KSMI, keyWord, key);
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
					if (row.softwarePairSelection === undefined)
						words.push({ ...controlInstruction(row, OpCode.MOV, row.a, valueWord, prior), op: ValueOperation.FromWords, rkMask: 0 });
					else emit(OpCode.MOV, row.a, row.softwarePairSelection === 0 ? valueWord : prior);
				} else {
					if (!row.scalarLiteralList && (valueType & referenceTypes) !== 0)
						emitOverwriteBarrier(words, row, misses, record, valueTag, scratch,
							(valueType & ~referenceTypes) !== 0, immediate(ValueTag.Float), immediate(GC_BLACK_HEADER_MASK), immediate(ValueTag.Thread));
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
		const entry = read ? context.indexTable : context.assignment;
		if (entry === undefined) throw new Error('Table access requires a linked BIOS table entry.');
		words.push({ ...controlInstruction(row, OpCode.LOADK, callBase, 0), symbolicReloc: entry });
		emit(OpCode.MOV, callBase + 1, receiver);
		if (integerKey) emit(OpCode.KSMI, callBase + 2, key);
		else emitOperand(words, row, callBase + 2, keyOperand);
		if (!read) {
			emitOperand(words, row, callBase + 3, row.c);
			const growth = row.fieldGrowthSlots ?? 0;
			emit(OpCode.KSMI, callBase + 4, freshReceiver ? ~growth : growth);
		}
		words.push({ ...controlInstruction(row, OpCode.MOV, callBase, 0), op: CallOperation.Call, b: read ? 3 : 5, c: read ? 2 : 1 });
		if (read) emit(OpCode.MOV, row.a, callBase, row.softwarePairSelection === undefined ? ValueMoveKind.Copy
			: row.softwarePairSelection === 0 ? ValueMoveKind.Payload : ValueMoveKind.Tag);
		patch(exits);
		maxStack = Math.max(maxStack, callBase + (read ? 3 : 5));
		// Keep authored locations at the operation's entrance. The source
		// range of every expanded instruction is supplied by the remapper.
		Object.assign(words[0], { statementRange: row.statementRange, resumeRange: row.resumeRange, resumeId: row.resumeId });
		expansions.set(row, words);
	}
	if (expansions.size === 0) return { ...set, maxStack };
	return { ...applyInstructionExpansions(set.instructions, set.ranges, undefined, expansions), maxStack };
}
