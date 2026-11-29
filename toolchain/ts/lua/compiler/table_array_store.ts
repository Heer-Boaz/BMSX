import { ValueTag } from '../../../../machine/ts/machine/cpu/value';
import { MAX_EXT_REGISTER_A, MAX_DISPLACED_MEMORY_WORD_OFFSET, MAX_WIDE_RK_CONST, ValueMoveKind } from '../../../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../../../machine/ts/spec/blua32/memory_access_kind';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { GC_BLACK_HEADER_MASK, StockTableField } from '../../firmware/stock_object_layout';
import type { ProgramConstant } from './program';
import type { Instruction } from './optimizer';
import { emitOverwriteBarrier } from './table_store_barrier';
import { controlInstruction, emitPhysicalOperand } from './window_instructions';

export type TableStoreConstant = (value: number | string) => number;

/** The input boundary detaches the existing Value kind and payload. Every
 * guarded RAM operation after that uses ordinary Integer words. On a hit,
 * the payload precedes the kind. An overwrite preserves an unchanged kind;
 * an unpublished constructor initializes both lanes. */
export function emitArraySlotStore(instructions: Instruction[], origin: Instruction, base: number,
	constant: TableStoreConstant, rhs: ProgramConstant | undefined, keyTagInBase = false, arrayKey?: number, sparseIntegerEntry?: number, fixedHashMisses?: Instruction[], probeKey?: number): Instruction | 'fallthrough' | undefined {
	const dynamic = origin.op === OpCode.SETT && origin.b >= 0;
	if (!dynamic && (arrayKey === undefined || arrayKey < 1)) return;
	const payloadAddress = base + (dynamic ? 6 : 5);
	if (payloadAddress > MAX_EXT_REGISTER_A) return;
	const slot = arrayKey === undefined ? 0 : arrayKey - 1;
	const displaced = slot !== 0 && slot <= MAX_DISPLACED_MEMORY_WORD_OFFSET;
	const constants = [ValueTag.Table, ValueTag.Nil, ValueTag.Float, 2, slot, displaced ? 0 : slot * 4, arrayKey ?? 1, GC_BLACK_HEADER_MASK, ValueTag.Integer, ValueTag.Thread, ValueTag.BuiltinFunction].map(constant);
	if (origin.literalArrayCapacity !== undefined) constants.push(constant(origin.literalArrayCapacity * 4));
	if (origin.literalListPrefix !== undefined) constants.push(constant(origin.literalListPrefix));
	if (constants.some(index => index > MAX_WIDE_RK_CONST)) return;
	const [table, zero, float, shift, fixedIndex, fixedByteIndex, fixedKey, blackMask, integer, edgeThread, edgeBuiltin, tagPlaneOffset, prefix] = constants.map(index => -1 - index);
	const miss: Instruction[] = fixedHashMisses ?? [];
	let outside: Instruction | undefined;
	const emit = (op: OpCode, a: number, b: number, c = 0) => {
		instructions.push(controlInstruction(origin, op, a, b, c));
	};
	const reject = (op: OpCode, test: 0 | 1, left: number, right: number) => {
		emit(op, test, left, right);
		const branch = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(branch);
		miss.push(branch);
	};
	const field = (out: number, receiver: number, offset: StockTableField) => {
		instructions.push({ ...controlInstruction(origin, OpCode.LOAD_MEM_D, out, receiver, MemoryAccessKind.Word), disp: offset >>> 2 });
	};

	const word = base, kind = base + 1, record = base + 2, tags = base + 3, hint = base + 4;
	const index = dynamic ? base + 5 : fixedIndex;
	const key = dynamic ? (probeKey ?? origin.b) : fixedKey;
	const dense = origin.literalKeyLane === 'denseSequence';
	const reservedSequence = dense || origin.literalKeyLane === 'sequence';
	if (dynamic) {
		if (!reservedSequence) {
			if (!keyTagInBase) emit(OpCode.MOV, word, key, ValueMoveKind.Tag);
			reject(OpCode.EQ, 0, word, integer);
			reject(OpCode.LE, 1, key, zero);
		}
		emit(OpCode.SUB, index, key, fixedKey);
	}
	if (!origin.freshReceiver) {
		emit(OpCode.MOV, word, origin.a, ValueMoveKind.Tag);
		reject(OpCode.EQ, 0, word, table);
	}
	const value = origin.c >= 0 ? origin.c : word;
	if (rhs === null) {
		// Nil has zero in both RAM lanes. One integer zero supplies both stores.
		emit(OpCode.K0, kind, 0);
	} else {
		if (origin.c < 0) emitPhysicalOperand(instructions, origin, value, origin.c);
		emit(OpCode.MOV, kind, value, ValueMoveKind.Tag);
	}
	// The constructor zeroed both planes. This list cursor visits each slot
	// exactly once, so a literal nil already has its final representation.
	const hole = origin.literalKeyLane === 'sequence' ? controlInstruction(origin, OpCode.JMP, 0, 0) : undefined;
	if (hole) {
		emit(OpCode.EQ, 1, kind, zero);
		instructions.push(hole);
	}
	emit(OpCode.MOV, record, origin.a, ValueMoveKind.Payload);
	// Stock firmware's overwrite barrier has no work on a nonblack receiver.
	// The emitted sequence has no safepoint before publishing the value.
	if (!origin.scalarLiteralList && (rhs === undefined || typeof rhs === 'string')) {
		emitOverwriteBarrier(instructions, origin, miss, record, kind, tags, rhs === undefined, float, blackMask, edgeThread, edgeBuiltin);
	}
	if (origin.literalArrayCapacity === undefined) {
		field(tags, record, StockTableField.ArrayCapacity);
		if (fixedHashMisses) {
			emit(OpCode.LE, 1, tags, index);
			outside = controlInstruction(origin, OpCode.JMP, 0, 0);
			instructions.push(outside);
		} else if (sparseIntegerEntry === undefined) reject(OpCode.LE, 1, tags, index);
		else {
			emit(OpCode.LE, 1, tags, index);
			instructions.push({ ...controlInstruction(origin, OpCode.JMP, 0, 0), target: sparseIntegerEntry });
		}
	}
	field(payloadAddress, record, StockTableField.ArrayStorage);
	if (origin.literalArrayCapacity === undefined) emit(OpCode.SHL, tags, tags, shift);
	emit(OpCode.ADD, tags, payloadAddress, origin.literalArrayCapacity === undefined ? tags : tagPlaneOffset);
	if (dynamic || slot !== 0) emit(OpCode.ADD, tags, tags, index);
	if (dynamic) {
		emit(OpCode.SHL, hint, index, shift);
		emit(OpCode.ADD, payloadAddress, payloadAddress, hint);
	}
	// Only a hole can invoke __newindex. For a plain table the null
	// metatable also leaves hint equal to the original nil tag.
	if (!origin.freshReceiver) {
		emit(OpCode.LOAD_MEM, hint, tags, MemoryAccessKind.U8);
		emit(OpCode.EQ, 0, hint, zero);
		const live = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(live);
		field(hint, record, StockTableField.Metatable);
		reject(OpCode.EQ, 0, hint, zero);
		live.target = instructions.length;
	}
	// A literal Integer is already the raw word consumed by STORE_MEM.
	const payload = rhs === null ? kind : word;
	if (rhs !== null && !(rhs && typeof rhs === 'object' && rhs.kind === 'integer')) emit(OpCode.MOV, word, value, ValueMoveKind.Payload);
	if (!dynamic && slot !== 0 && !displaced) emit(OpCode.ADD, payloadAddress, payloadAddress, fixedByteIndex);
	if (displaced) {
		instructions.push({ ...controlInstruction(origin, OpCode.STORE_MEM_D, payload, payloadAddress, MemoryAccessKind.Word), disp: slot });
	} else emit(OpCode.STORE_MEM, payload, payloadAddress, MemoryAccessKind.Word);
	if (!origin.freshReceiver) emit(OpCode.EQ, 0, hint, kind);
	emit(OpCode.STORE_MEM, kind, tags, MemoryAccessKind.U8);
	// As in the BIOS, publish the length frontier after the value lanes.
	if (!reservedSequence) field(hint, record, StockTableField.LengthHint);
	const emitFrontier = (previous: number, next: number) => {
		if (dynamic) {
			// Both frontier values are already in registers. Predicate the
			// single store, also when a runtime RHS selected this arm.
			emit(OpCode.EQ, 1, hint, previous);
			instructions.push({ ...controlInstruction(origin, OpCode.STORE_MEM_D, next, record, MemoryAccessKind.Word),
				disp: StockTableField.LengthHint >>> 2 });
			return;
		}
		emit(OpCode.EQ, 0, hint, previous);
		const keep = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(keep);
		emitPhysicalOperand(instructions, origin, word, next);
		instructions.push({ ...controlInstruction(origin, OpCode.STORE_MEM_D, word, record, MemoryAccessKind.Word),
			disp: StockTableField.LengthHint >>> 2 });
		keep.target = instructions.length;
		return keep;
	};
	if (dense) {
		// A fresh non-nil sequence advances by exactly one, including
		// after a preceding element used the out-of-line barrier.
		instructions.push({ ...controlInstruction(origin, OpCode.STORE_MEM_D, key, record, MemoryAccessKind.Word),
			disp: StockTableField.LengthHint >>> 2 });
	} else if (reservedSequence) {
		// The first literal nil ends the contiguous prefix permanently.
		if (origin.literalListPrefix !== 0) {
			emit(OpCode.LE, 1, key, prefix);
			instructions.push({ ...controlInstruction(origin, OpCode.STORE_MEM_D, key, record, MemoryAccessKind.Word),
				disp: StockTableField.LengthHint >>> 2 });
		}
	} else if (rhs === undefined) {
		emit(OpCode.EQ, 1, kind, zero);
		const erase = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(erase);
		const keep = emitFrontier(index, key);
		const advanced = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(advanced);
		erase.target = instructions.length;
		emitFrontier(key, index);
		advanced.target = instructions.length;
		if (keep) keep.target = instructions.length;
	} else if (rhs === null) emitFrontier(key, index);
	else emitFrontier(index, key);
	if (hole) hole.target = instructions.length;
	emit(OpCode.MOV, base, 0, ValueMoveKind.SetTopImmediate);
	if (miss.length === 0 && !outside) return 'fallthrough';
	const hit = controlInstruction(origin, OpCode.JMP, 0, 0);
	instructions.push(hit);
	if (outside) outside.target = instructions.length;
	if (!fixedHashMisses) for (const branch of miss) branch.target = instructions.length;
	return hit;
}
