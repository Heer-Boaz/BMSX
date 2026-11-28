import { ValueTag } from '../../../../machine/ts/machine/cpu/value';
import { BLUA32_STRING_RECORD_ALIGNMENT_SHIFT } from '../../../../machine/ts/spec/blua32/image_format';
import { MAX_WIDE_RK_CONST, ValueMoveKind } from '../../../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../../../machine/ts/spec/blua32/memory_access_kind';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { GC_COLOR_MASK, GC_COLOR_OFFSET, StockTableField } from '../../firmware/stock_object_layout';
import type { ProgramConstant } from './program';
import type { Instruction } from './optimizer';
import type { TableStoreIntegerConstant } from './table_array_store';
import { controlInstruction, emitPhysicalOperand } from './window_instructions';

export const STRING_HOME_OVERWRITE_WORDS = 7;

// An occupied String home node proves the match without inspecting its
// chain. Only its value lanes may change; the key, links and census stay intact.
export function emitStringHomeOverwrite(instructions: Instruction[], origin: Instruction, base: number,
	constant: TableStoreIntegerConstant, rhs: ProgramConstant | undefined, miss: Instruction[]): Instruction | undefined {
	if (origin.freshReceiver || rhs === null) return;
	const constants = [ValueTag.Table, ValueTag.Nil, ValueTag.Float, ValueTag.String, 1, 2,
		BLUA32_STRING_RECORD_ALIGNMENT_SHIFT, ValueTag.DeadKey, GC_COLOR_OFFSET, GC_COLOR_MASK].map(constant);
	if (constants.some(index => index > MAX_WIDE_RK_CONST)) return;
	const [table, zero, float, string, one, shift2, shift3, dead, colorOffset, colorMask] = constants.map(index => -1 - index);
	let otherKind: Instruction | undefined;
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

	const word = base, kind = base + 1, words = base + 2, capacity = base + 3;
	const key = base + 4, home = base + 5, work = base + 6;
	const dynamic = origin.op === OpCode.SETT;
	const keyOperand = dynamic ? origin.b : -1 - origin.b;
	const keyValue = keyOperand < 0 ? key : keyOperand;
	if (dynamic) {
		if (keyOperand < 0) emitPhysicalOperand(instructions, origin, key, keyOperand);
		emit(OpCode.MOV, word, keyValue, ValueMoveKind.Tag);
		emit(OpCode.EQ, 0, word, string);
		otherKind = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(otherKind);
	}
	emit(OpCode.MOV, word, origin.a, ValueMoveKind.Tag);
	reject(OpCode.EQ, 0, word, table);
	const value = origin.c >= 0 ? origin.c : word;
	if (origin.c < 0) emitPhysicalOperand(instructions, origin, value, origin.c);
	emit(OpCode.MOV, kind, value, ValueMoveKind.Tag);
	if (rhs === undefined) reject(OpCode.LE, 1, kind, zero);
	emit(OpCode.MOV, words, origin.a, ValueMoveKind.Payload);
	if (rhs === undefined || typeof rhs === 'string') {
		const scalar = rhs === undefined ? controlInstruction(origin, OpCode.JMP, 0, 0) : undefined;
		if (scalar) {
			emit(OpCode.LE, 1, kind, float);
			instructions.push(scalar);
		}
		emit(OpCode.ADD, work, words, colorOffset);
		emit(OpCode.LOAD_MEM, work, work, MemoryAccessKind.U8);
		emit(OpCode.BAND, work, work, colorMask);
		reject(OpCode.EQ, 1, work, colorMask);
		if (scalar) scalar.target = instructions.length;
	}
	field(capacity, words, StockTableField.Metatable);
	reject(OpCode.EQ, 0, capacity, zero);
	field(capacity, words, StockTableField.HashCapacity);
	reject(OpCode.EQ, 1, capacity, zero);
	field(words, words, StockTableField.HashStorage);

	// This LOADK receives the bound String identity, independent of where
	// the literal's bytes first lived or where the linker placed its copy.
	if (!dynamic) emitPhysicalOperand(instructions, origin, key, keyOperand);
	emit(OpCode.MOV, key, keyValue, ValueMoveKind.Payload);
	emit(OpCode.SHR, home, key, shift3);
	emit(OpCode.SUB, work, capacity, one);
	emit(OpCode.BAND, home, home, work);
	emit(OpCode.SHL, work, home, shift2);
	emit(OpCode.ADD, work, words, work);
	emit(OpCode.LOAD_MEM, work, work, MemoryAccessKind.Word);
	reject(OpCode.EQ, 0, work, key);

	emit(OpCode.SHL, key, capacity, shift3); // Two payload word planes precede the tag planes.
	emit(OpCode.ADD, key, words, key);
	emit(OpCode.ADD, key, key, home);
	emit(OpCode.LOAD_MEM, work, key, MemoryAccessKind.U8);
	reject(OpCode.EQ, 0, work, string);
	emit(OpCode.ADD, key, key, capacity);
	emit(OpCode.LOAD_MEM, work, key, MemoryAccessKind.U8);
	reject(OpCode.EQ, 1, work, zero);
	reject(OpCode.EQ, 1, work, dead); // Neither retained-key form is a live mapping.

	emit(OpCode.MOV, word, value, ValueMoveKind.Payload);
	emit(OpCode.ADD, home, home, capacity);
	emit(OpCode.SHL, home, home, shift2);
	emit(OpCode.ADD, words, words, home);
	emit(OpCode.STORE_MEM, word, words, MemoryAccessKind.Word);
	emit(OpCode.EQ, 1, work, kind);
	const sameKind = controlInstruction(origin, OpCode.JMP, 0, 0);
	instructions.push(sameKind);
	emit(OpCode.STORE_MEM, kind, key, MemoryAccessKind.U8);
	sameKind.target = instructions.length;
	emit(OpCode.MOV, base, 0, ValueMoveKind.SetTopImmediate);
	const hit = controlInstruction(origin, OpCode.JMP, 0, 0);
	instructions.push(hit);
	if (otherKind) otherKind.target = instructions.length;
	return hit;
}
