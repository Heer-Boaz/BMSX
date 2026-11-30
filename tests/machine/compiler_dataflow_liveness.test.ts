import assert from 'node:assert/strict';
import test from 'node:test';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { ValueMoveKind } from '../../machine/ts/spec/blua32/instruction_format';
import { buildBasicBlocks, buildBlockGraph } from '../../toolchain/ts/lua/compiler/control_flow';
import { CallOperation } from '../../toolchain/ts/lua/compiler/ir_opcode';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';
import { computeBlockOpenUpvaluesIn, computeInstructionLivenessAt } from '../../toolchain/ts/lua/compiler/optimizer/liveness';

const row = (op: Instruction['op'], a = 0, b = 0, c = 0, extra: Partial<Instruction> = {}): Instruction =>
	({ op, a, b, c, format: 'ABC', rkMask: 0, target: null, ...extra });
const members = (set: Uint8Array): number[] => [...set.keys()].filter(index => set[index] !== 0);

test('register liveness joins both diamond arms and carries loop inputs across word boundaries', () => {
	const instructions = [
		row(OpCode.IEQ, 0, 0, -1, { rkMask: 2 }),
		row(OpCode.JMP, 0, 0, 0, { format: 'AsBx', target: 4 }),
		row(OpCode.MOV, 64, 31, ValueMoveKind.Copy),
		row(OpCode.JMP, 0, 0, 0, { format: 'AsBx', target: 5 }),
		row(OpCode.MOV, 64, 32, ValueMoveKind.Copy),
		row(OpCode.ADD, 95, 64, 63),
		row(OpCode.LTU, 0, 95, 127),
		row(OpCode.JMP, 0, 0, 0, { format: 'AsBx', target: 0 }),
		row(CallOperation.Return, 95, 2),
	];
	const before = computeInstructionLivenessAt(instructions, 128, [0, 5, 8], () => [], 'in');
	assert.deepEqual(before.map(members), [[0, 31, 32, 63, 127], [0, 31, 32, 63, 64, 127], [95]]);
	const after = computeInstructionLivenessAt(instructions, 128, [2, 5, 7, 8], () => [], 'out');
	assert.deepEqual(after.map(members), [[0, 31, 32, 63, 64, 127], [0, 31, 32, 63, 95, 127], [0, 31, 32, 63, 127], []]);
});

test('call liveness retains borrowed inputs and captured homes while killing the outgoing suffix', () => {
	const instructions = [
		row(OpCode.K0, 64),
		row(OpCode.JMP, 0, 0, 0, { format: 'AsBx', target: 3 }),
		row(OpCode.MOV, 64, 127, ValueMoveKind.Copy),
		row(CallOperation.Call, 31, 4, 2, { borrowedPairs: 2, boundFunctionProto: 0 }),
		row(CallOperation.Return, 31, 2),
	];
	const captures = () => [{ inStack: true, index: 128 }];
	assert.deepEqual(computeInstructionLivenessAt(instructions, 129, [0, 3], captures, 'in').map(members),
		[[29, 30, 31, 32, 33, 34, 128], [29, 30, 31, 32, 33, 34, 128]]);
	assert.deepEqual(computeInstructionLivenessAt(instructions, 129, [3], captures, 'out').map(members), [[31]]);
});

test('closing jumps retain exactly the captured prefix at every packed-word boundary', () => {
	for (const limit of [0, 1, 31, 32, 33, 63, 64, 65, 127, 128, 129]) {
		const instructions = [
			row(CallOperation.Call, 0, 1, 1, { unknownFunctionBinding: true }),
			row(OpCode.JMP, limit + 1, 0, 0, { format: 'AsBx', target: 2 }),
			row(CallOperation.Return, 0, 1),
		];
		const blocks = buildBasicBlocks(instructions), graph = buildBlockGraph(instructions, blocks);
		const incoming = computeBlockOpenUpvaluesIn(instructions, blocks, graph, 128, () => []);
		assert.deepEqual(members(incoming[graph.blockForIndex[2]]), Array.from({ length: limit }, (_, index) => index), `closing at ${limit}`);
	}
});

test('open captures join closed prefixes and propagate through backedges', () => {
	const instructions = [
		row(CallOperation.Call, 0, 1, 1, { boundFunctionProto: 0 }),
		row(OpCode.IEQ, 0, 0, -1, { rkMask: 2 }),
		row(OpCode.JMP, 64, 0, 0, { format: 'AsBx', target: 4 }),
		row(OpCode.JMP, 33, 0, 0, { format: 'AsBx', target: 4 }),
		row(OpCode.IEQ, 0, 0, -1, { rkMask: 2 }),
		row(OpCode.JMP, 1, 0, 0, { format: 'AsBx', target: 1 }),
		row(CallOperation.Return, 0, 1),
	];
	const captured = [31, 32, 63, 64, 127, 128];
	const blocks = buildBasicBlocks(instructions), graph = buildBlockGraph(instructions, blocks);
	const incoming = computeBlockOpenUpvaluesIn(instructions, blocks, graph, 128,
		() => captured.map(index => ({ inStack: true, index })));
	assert.deepEqual(members(incoming[graph.blockForIndex[1]]), captured);
	assert.deepEqual(members(incoming[graph.blockForIndex[4]]), [31, 32]);
	assert.deepEqual(members(incoming[graph.blockForIndex[6]]), [31, 32]);
});
