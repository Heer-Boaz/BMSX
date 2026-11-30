import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CallOperation } from '../../toolchain/ts/lua/compiler/ir_opcode';
import { ValueMoveKind } from '../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';
import { allocateFrameSlots } from '../../toolchain/ts/lua/compiler/optimizer/frame_slots';
import { computeMaxRegister, isPureInstruction } from '../../toolchain/ts/lua/compiler/optimizer/instructions';
import { collectInstructionDefs, collectInstructionUses } from '../../toolchain/ts/lua/compiler/optimizer/liveness';

test('marked constructor IR is removable unlike ordinary calls, and preserves its argument prefix', () => {
	const instruction: Instruction = { op: CallOperation.Call, format: 'ABC', a: 9, b: 3, c: 2, rkMask: 0, target: null, tableConstructor: true };
	assert.deepEqual(collectInstructionUses(instruction, 15, () => []), [9, 10, 11]);
	assert.deepEqual(collectInstructionDefs(instruction, 15), [9, 10, 11, 12, 13, 14, 15]);
	assert.equal(computeMaxRegister([instruction]), 11);
	assert.equal(isPureInstruction(instruction), true);
	assert.equal(isPureInstruction({ ...instruction, tableConstructor: undefined }), false);

	const load = (a: number): Instruction => ({ ...instruction, op: OpCode.K1, a, b: 0, c: 0 });
	const unrelated = { ...instruction, op: OpCode.MOV, a: 15, b: 9, c: ValueMoveKind.Copy };
	const allocated = allocateFrameSlots([load(4), load(9), load(10), load(11), instruction, unrelated, { ...unrelated, b: 4 }], 16, 0, () => []);
	assert.ok(allocated);
	assert.deepEqual([...allocated.slots.slice(9, 12)], [1, 2, 3], 'compaction does not split the window');
	assert.equal(allocated.instructions[4].a, 1);
	assert.equal(allocated.slots[4], 0);
	assert.ok(allocated.maxStack < 16, 'unrelated registers can still move');
});

test('nil padding writes the relocated result home on the empty-return path', () => {
	const clear: Instruction = { op: OpCode.LOADNIL, format: 'ABC', a: 7, b: 2, c: 0, rkMask: 0, target: null };
	const ret: Instruction = { ...clear, op: CallOperation.Return, b: 3 };
	const allocated = allocateFrameSlots([clear, ret], 9, 1, () => []);
	assert.ok(allocated);
	const [padding, result] = allocated.instructions;
	assert.notEqual(result.a, 7);
	assert.equal(padding.a, result.a);
	assert.equal(padding.b, 2);
	assert.equal(allocated.slots[8], result.a + 1);
});
