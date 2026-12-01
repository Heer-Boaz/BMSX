import { MemoryAccessKind } from '../../../../machine/ts/spec/blua32/memory_access_kind';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import { StockTableField } from '../../firmware/stock_object_layout';
import type { Instruction } from './optimizer';
import { controlInstruction } from './window_instructions';

// This is the stock firmware's overwrite barrier, not the collector's
// insertion barrier. The caller must still prove that the key is present
// (or that an array hole needs no key edge) before storing the value.
export function emitOverwriteBarrier(instructions: Instruction[], origin: Instruction, misses: Instruction[],
	record: number, kind: number, scratch: number, dynamic: boolean,
	float: number, black: number, lastReference: number, codeFunction: number): void {
	const done: Instruction[] = [];
	const branch = (op: OpCode, test: number, left: number, right: number, edges: Instruction[]) => {
		const jump = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(controlInstruction(origin, op, test, left, right), jump);
		edges.push(jump);
	};
	if (dynamic) branch(OpCode.ILE, 1, kind, float, done);
	instructions.push({ ...controlInstruction(origin, OpCode.LOAD_MEM_D, scratch, record, MemoryAccessKind.Word),
		disp: StockTableField.Kind >>> 2 }, controlInstruction(origin, OpCode.BAND, scratch, scratch, black));
	if (dynamic) {
		branch(OpCode.IEQ, 0, scratch, black, done);
		branch(OpCode.ILT, 1, lastReference, kind, done);
		branch(OpCode.IEQ, 1, kind, codeFunction, done);
		const miss = controlInstruction(origin, OpCode.JMP, 0, 0);
		instructions.push(miss);
		misses.push(miss);
	} else branch(OpCode.IEQ, 1, scratch, black, misses); // Known String.
	for (const jump of done) jump.target = instructions.length;
}
