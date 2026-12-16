import assert from 'node:assert/strict';
import test from 'node:test';
import { OpCode, ValueMoveKind } from '../../machine/ts/spec/blua32/opcode';
import { buildBasicBlocks, buildBlockGraph } from '../../toolchain/ts/lua/compiler/control_flow';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';
import { computeBlockLiveness, computeBlockOpenUpvaluesIn, computeInstructionLivenessAt } from '../../toolchain/ts/lua/compiler/optimizer/liveness';

const row = (op: Instruction['op'], a = 0, b = 0, c = 0, extra: Partial<Instruction> = {}): Instruction =>
	({ op, a, b, c, format: 'ABC', rkMask: 0, target: null, ...extra });
const members = (set: Uint8Array): number[] => [...set.keys()].filter(index => set[index] !== 0);

test('register liveness joins both diamond arms and carries loop inputs across word boundaries', () => {
	const instructions = [
		row(OpCode.EQ, 0, 0, -1, { rkMask: 2 }),
		row(OpCode.JMP, 0, 0, 0, { format: 'AsBx', target: 4 }),
		row(OpCode.MOV, 64, 31, ValueMoveKind.Copy),
		row(OpCode.JMP, 0, 0, 0, { format: 'AsBx', target: 5 }),
		row(OpCode.MOV, 64, 32, ValueMoveKind.Copy),
		row(OpCode.ADD, 95, 64, 63),
		row(OpCode.LT, 0, 95, 127),
		row(OpCode.JMP, 0, 0, 0, { format: 'AsBx', target: 0 }),
		row(OpCode.RET, 95, 2),
	];
	const resolveClosure = () => [];
	const liveness = computeBlockLiveness(instructions, 128, resolveClosure);
	const before = computeInstructionLivenessAt(instructions, 128, [0, 5, 8], resolveClosure, 'in', liveness);
	assert.deepEqual(before.map(members), [[0, 31, 32, 63, 127], [0, 31, 32, 63, 64, 127], [95]]);
	const after = computeInstructionLivenessAt(instructions, 128, [2, 5, 7, 8], resolveClosure, 'out', liveness);
	assert.deepEqual(after.map(members), [[0, 31, 32, 63, 64, 127], [0, 31, 32, 63, 95, 127], [0, 31, 32, 63, 127], []]);
});

// A child that captures every register of the creating frame.
const everyRegister = Array.from({ length: 129 }, (_, index) => ({ inStack: true, index, immutable: false }));

test('closing jumps retain exactly the captured prefix at every packed-word boundary', () => {
	for (const limit of [0, 1, 31, 32, 33, 63, 64, 65, 127, 128, 129]) {
		const instructions = [
			row(OpCode.CLOSURE, 0, 1, 0),
			row(OpCode.UCLO, limit, 0, 0, { format: 'AsBx', target: 2 }),
			row(OpCode.RET, 0, 1),
		];
		const blocks = buildBasicBlocks(instructions), graph = buildBlockGraph(instructions, blocks);
		const incoming = computeBlockOpenUpvaluesIn(instructions, blocks, graph, 128, () => everyRegister);
		assert.deepEqual(members(incoming[graph.blockForIndex[2]]), Array.from({ length: limit }, (_, index) => index), `closing at ${limit}`);
	}
});

test('open captures join closed prefixes and propagate through backedges', () => {
	const instructions = [
		row(OpCode.CLOSURE, 0, 0),
		row(OpCode.EQ, 0, 0, -1, { rkMask: 2 }),
		row(OpCode.UCLO, 63, 0, 0, { format: 'AsBx', target: 4 }),
		row(OpCode.UCLO, 32, 0, 0, { format: 'AsBx', target: 4 }),
		row(OpCode.EQ, 0, 0, -1, { rkMask: 2 }),
		row(OpCode.UCLO, 0, 0, 0, { format: 'AsBx', target: 1 }),
		row(OpCode.RET, 0, 1),
	];
	const captured = [31, 32, 63, 64, 127, 128];
	const blocks = buildBasicBlocks(instructions), graph = buildBlockGraph(instructions, blocks);
	const incoming = computeBlockOpenUpvaluesIn(instructions, blocks, graph, 128,
		() => captured.map(index => ({ inStack: true, index })));
	assert.deepEqual(members(incoming[graph.blockForIndex[1]]), captured);
	assert.deepEqual(members(incoming[graph.blockForIndex[4]]), [31, 32]);
	assert.deepEqual(members(incoming[graph.blockForIndex[6]]), [31, 32]);
});


test('a generic for reads its iterator block and defines its results across bitset groups', () => {
	const instructions = [
		row(OpCode.ISNEXT, 33, 0, 0, { format: 'AsBx', target: 2 }),
		row(OpCode.RET, 34, 3),
		row(OpCode.ITERN, 33, 3, 4),
		row(OpCode.ITERL, 33, 0, 0, { format: 'AsBx', target: 1 }),
		row(OpCode.RET, 0, 1),
	];
	assert.deepEqual(computeInstructionLivenessAt(instructions, 40, [0, 1, 2, 3], () => [], 'in').map(members),
		[[30, 31, 32, 33], [34, 35], [30, 31, 32, 33], [33, 34, 35]]);
});
