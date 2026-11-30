import { NumericOperation } from '../../toolchain/ts/lua/compiler/ir_opcode';
import { WordCallRegister } from '../../toolchain/ts/lua/compiler/call_abi';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { PROGRAM_STACK_ROOT_TAG_SHIFT } from '../../toolchain/ts/lua/compiler/program';
import { BASE_BX_BITS, ValueMoveKind } from '../../machine/ts/spec/blua32/instruction_format';
import { layoutPhysicalBranches, resolveStackMapContinuations } from '../../toolchain/ts/lua/compiler/physical_branch_layout';
import { planCallRootMaps } from '../../toolchain/ts/lua/compiler/optimizer/word_roots';
import { CallOperation } from '../../toolchain/ts/lua/compiler/ir_opcode';
import { BLUA32_STACK_MAP_PAIR_BIT } from '../../machine/ts/spec/blua32/image_format';
import { planWordFrame } from '../../toolchain/ts/lua/compiler/optimizer/word_frame';
import { emitWordValuePayload, emitWordValueTag } from '../../toolchain/ts/lua/compiler/word_values';
import { selectWordNumericOperation, WordNumericConversion as C } from '../../toolchain/ts/lua/compiler/word_numeric';
import assert from 'node:assert/strict';
import test from 'node:test';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';
import { inferSsaValueTypes, SsaValueType as T, wordValueWidth, WordValueWidth } from '../../toolchain/ts/lua/compiler/optimizer/value_types';

const row = (op: Instruction["op"], a: number, b = 0, target: number | null = null): Instruction =>
	({ op, a, b, c: 0, format: target === null ? 'ABC' : 'AsBx', rkMask: 0, target });

test('a single branch definition does not narrow an incoming value at the join', () => {
	const graph = inferSsaValueTypes([
		row(OpCode.IEQ, 1, 1),
		row(OpCode.K1, 0),
		row(OpCode.MOV, 2, 0),
	], { constPool: [], getClosureUpvalues: () => [], relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	assert.equal(graph.types[graph.instrDefs[2][0].valueId], T.Any);
});

test('SSA joins both numeric representations; an open writable capture invalidates a proof', () => {
	const code = [
		row(OpCode.IEQ, 1, 1),
		row(OpCode.JMP, 0, 0, 4),
		row(OpCode.K1, 0),
		row(OpCode.JMP, 0, 0, 5),
		row(OpCode.LOADK, 0, 0),
		row(OpCode.MOV, 2, 0),
	];
	const context = { constPool: [{ kind: 'float', word: 0x3f800000 }] as const, getClosureUpvalues: () => [], relocatedConstIndices: new Set<number>() };
	for (const [written, expected] of [[[], T.Number], [[0], T.Any]] as const) {
		const graph = inferSsaValueTypes(code, { ...context, closureWrittenRegisters: new Set(written) });
		assert.equal(graph.types[graph.instrDefs[5][0].valueId], expected);
	}
});

test('floor division and remainder use both operand facts and retain integer induction', () => {
	const code = [
		row(OpCode.K1, 0),
		row(OpCode.KSMI, 1, 2),
		{ ...row(OpCode.LOADK, 2), format: 'ABx' as const },
		{ ...row(NumericOperation.FloorDivide, 3, 0), c: 1 },
		{ ...row(NumericOperation.Modulus, 4, 0), c: 2 },
		{ ...row(NumericOperation.FloorDivide, 5, 0), c: 6 },
		{ ...row(OpCode.ADD, 0, 0), c: 1, languageArithmetic: true as const },
		row(OpCode.JMP, 0, 0, 3),
	];
	const types = inferSsaValueTypes(code, {
		constPool: [{ kind: 'float', word: 0x40000000 }],
		getClosureUpvalues: () => [], relocatedConstIndices: new Set(), closureWrittenRegisters: new Set(),
	});
	assert.equal(types.operand(3, 'b'), T.Integer);
	assert.deepEqual([3, 4, 5].map(at => types.types[types.instrDefs[at][0].valueId]),
		[T.Integer, T.Float, T.Number]);
});

test('word layout distinguishes known nil, single words and dynamic pairs', () => {
	assert.equal(wordValueWidth(T.Nil), WordValueWidth.NoWord);
	assert.equal(wordValueWidth(T.Table), WordValueWidth.Single);
	assert.equal(wordValueWidth(T.Number), WordValueWidth.Pair);
	assert.equal(wordValueWidth(T.Any), WordValueWidth.Pair);
});

test('typed numeric selection widens arithmetic but preserves exact mixed comparison', () => {
	assert.deepEqual(selectWordNumericOperation(OpCode.ADD, T.Integer, T.Float),
		{ opcode: OpCode.FADD, conversion: C.LeftToFloat });
	assert.deepEqual(selectWordNumericOperation(OpCode.MUL, T.Integer, T.Integer),
		{ opcode: OpCode.MUL, conversion: C.None });
	assert.equal(selectWordNumericOperation(NumericOperation.Equal, T.Integer, T.Float), undefined);
	assert.equal(selectWordNumericOperation(OpCode.ADD, T.Number, T.Integer), undefined);
});


test('captured word homes retain both words without memory-alignment padding', () => {
	const rows = [
		row(OpCode.K1, 1),
		row(OpCode.KNIL, 2),
		{ ...row(OpCode.K1, 3), boundFunctionProto: 0 },
		row(OpCode.K1, 4),
		row(OpCode.K1, 5),
		row(OpCode.KFALSE, 5),
	];
	const types = inferSsaValueTypes(rows, { constPool: [], getClosureUpvalues: () => [], relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	const frame = planWordFrame(rows, types, 6, 1, () => [{ inStack: true, index: 3 }]);
	assert.deepEqual(Array.from(frame.widths), [2, 1, 0, 2, 1, 2]);
	assert.deepEqual(Array.from(frame.bases), [8, 10, 11, 11, 13, 14]);
	assert.equal(frame.wordCount, 16);
});


test('suspended caller roots exclude unborn results but include captured and retained homes', () => {
	const rows: Instruction[] = [
		{ ...row(OpCode.K1, 1), boundFunctionProto: 0 },
		{ ...row(OpCode.K0, 2), op: CallOperation.Call, b: 1, c: 2, tableConstructor: true },
		row(OpCode.MOV, 3, 2),
		{ ...row(OpCode.K0, 4), op: CallOperation.Call, b: 1, c: 2 },
		{ ...row(OpCode.K0, 3), op: CallOperation.Return, b: 3 },
	];
	const captures = () => [{ inStack: true, index: 1 }];
	const types = inferSsaValueTypes(rows, { constPool: [], getClosureUpvalues: () => [], relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	const frame = planWordFrame(rows, types, 5, 1, captures);
	const roots = planCallRootMaps(rows, frame, captures);
	assert.deepEqual(roots.get(3)!.roots, [WordCallRegister.Callable | BLUA32_STACK_MAP_PAIR_BIT, frame.bases[1] | BLUA32_STACK_MAP_PAIR_BIT, frame.bases[3] | (ValueTag.Table << PROGRAM_STACK_ROOT_TAG_SHIFT)]);
});


test('safe-point offsets follow final physical branch relaxation', () => {
	const span = 1 << (BASE_BX_BITS - 1);
	const rows = new Array<Instruction>(span + 1).fill(row(OpCode.K0, 3));
	rows[0] = row(OpCode.JAL, 0, 0, rows.length);
	const wordWidths = new Uint8Array(rows.length).fill(1);
	const starts = new Uint32Array(rows.length + 1);
	layoutPhysicalBranches([{ instructions: rows, wordWidths, starts }]);
	assert.equal(wordWidths[0], 2);
	assert.equal(starts[rows.length], span + 2);
	assert.deepEqual(resolveStackMapContinuations(starts, [{ instruction: 1, roots: [] }]), [{ pcOffset: 8, roots: [] }]);
});

test('SSA proves captured bindings are closures without assuming ROM flags for capture-free bindings', () => {
	const rows: Instruction[] = [
		{ ...row(OpCode.K0, 2), op: CallOperation.Call, b: 2, c: 2, boundFunctionProto: 0 },
		row(OpCode.MOV, 0, 2),
		{ ...row(OpCode.K0, 2), op: CallOperation.Call, b: 2, c: 2, boundFunctionProto: 1 },
	];
	const graph = inferSsaValueTypes(rows, {
		constPool: [], relocatedConstIndices: new Set(), closureWrittenRegisters: new Set(),
		getClosureUpvalues: proto => proto === 0 ? [{ inStack: true, index: 1 }] : [],
	});
	assert.equal(graph.types[graph.instrDefs[0].find(def => def.reg === 2)!.valueId], T.Closure);
	assert.equal(graph.types[graph.instrDefs[1][0].valueId], T.Closure);
	assert.equal(graph.types[graph.instrDefs[2].find(def => def.reg === 2)!.valueId], T.Closure | T.CodeFunction);
});

test('a tag test narrows only the dominated edge and never a writable capture', () => {
	const rows: Instruction[] = [
		{ ...row(OpCode.MOV, 1, 0), c: ValueMoveKind.Tag },
		{ ...row(NumericOperation.Equal, 1, 1), c: -1, rkMask: 2 },
		row(OpCode.JMP, 0, 0, 4),
		row(OpCode.JMP, 0, 0, 6),
		{ ...row(OpCode.ADD, 2, 0), c: -2, rkMask: 2 },
		row(OpCode.JMP, 0, 0, 7),
		{ ...row(OpCode.ADD, 2, 0), c: -2, rkMask: 2 },
		{ ...row(OpCode.ADD, 3, 0), c: -2, rkMask: 2 },
	];
	const context = {
		constPool: [{ kind: 'integer', word: ValueTag.Integer }, { kind: 'integer', word: 1 }] as const,
		getClosureUpvalues: () => [], relocatedConstIndices: new Set<number>(),
	};
	const graph = inferSsaValueTypes(rows, { ...context, closureWrittenRegisters: new Set() });
	assert.equal(graph.operand(4, 'b'), T.Integer);
	assert.equal(graph.useType(4, graph.instrUses[4][0].valueId), T.Integer);
	assert.equal(graph.types[graph.instrDefs[4][0].valueId], T.Integer);
	assert.equal(graph.operand(6, 'b'), T.Any & ~T.Integer);
	assert.equal(graph.operand(7, 'b'), T.Any);
	const captured = inferSsaValueTypes(rows, { ...context, closureWrittenRegisters: new Set([0]) });
	assert.equal(captured.operand(4, 'b'), T.Any);
});

test('a phi joins the tag proof on its incoming path with the replacement on the other path', () => {
	const rows: Instruction[] = [
		{ ...row(OpCode.MOV, 1, 0), c: ValueMoveKind.Tag },
		{ ...row(NumericOperation.Equal, 1, 1), c: -1, rkMask: 2 },
		row(OpCode.JMP, 0, 0, 5),
		row(OpCode.K0, 0),
		row(OpCode.JMP, 0, 0, 5),
		row(OpCode.MOV, 2, 0),
	];
	const graph = inferSsaValueTypes(rows, {
		constPool: [{ kind: 'integer', word: ValueTag.Integer }],
		getClosureUpvalues: () => [], relocatedConstIndices: new Set(), closureWrittenRegisters: new Set(),
	});
	assert.equal(graph.operand(5, 'b'), T.Integer);
});

test('tag and payload intrinsics lower to software words even when a typed value is boxed', () => {
	const code: Instruction[] = [];
	const origin = row(OpCode.MOV, 0);
	const pair = { slot: 4, width: WordValueWidth.Pair };
	emitWordValueTag(code, origin, 0, pair, T.Integer, 6);
	emitWordValueTag(code, origin, 1, pair, T.Any, 6);
	emitWordValueTag(code, origin, 2, pair, T.Boolean, 6);
	emitWordValuePayload(code, origin, 3, { slot: 7, width: WordValueWidth.Single }, T.Boolean);
	emitWordValuePayload(code, origin, 4, pair, T.Float);
	assert.deepEqual(code.map(({ op, a, b, c }) => [op, a, b, c]), [
		[OpCode.KSMI, 0, ValueTag.Integer, 0],
		[OpCode.MOV, 1, 5, 0], [OpCode.MOV, 2, 5, 0], [OpCode.K0, 3, 0, 0],
	]);
});

test('root planning records a resumable supervisor boundary, not a non-resumable trap request', () => {
	const rows: Instruction[] = [
		row(OpCode.SVC, 1),
		{ ...row(OpCode.SVC, 1), resumableSupervisorCall: true },
		{ ...row(OpCode.K0, 0), op: CallOperation.Return, b: 2 },
	];
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, {
		constPool: [], getClosureUpvalues: resolve, relocatedConstIndices: new Set(), closureWrittenRegisters: new Set(),
	});
	const frame = planWordFrame(rows, types, 2, 2, resolve);
	const maps = planCallRootMaps(rows, frame, resolve);
	assert.deepEqual([...maps.keys()], [1]);
	assert.deepEqual(maps.get(1)!.roots,
		[WordCallRegister.Callable | BLUA32_STACK_MAP_PAIR_BIT, frame.bases[0] | BLUA32_STACK_MAP_PAIR_BIT]);
	assert.deepEqual(maps.get(1)!.tuples, [{ first: WordCallRegister.First, count: WordCallRegister.Count }]);
});

test('a safe point retains an incoming vararg tuple only while a successor needs it', () => {
	const point = { ...row(OpCode.SVC, 1), resumableSupervisorCall: true as const, inlineSupervisorWindow: true as const };
	const rows = [
		point,
		{ ...row(OpCode.K0, 0), op: CallOperation.Varargs, b: 2 },
		{ ...point },
		{ ...row(OpCode.K0, 0), op: CallOperation.Return, b: 2 },
	];
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, {
		constPool: [], getClosureUpvalues: resolve, relocatedConstIndices: new Set(), closureWrittenRegisters: new Set(),
	});
	const maps = planCallRootMaps(rows, planWordFrame(rows, types, 2, 0, resolve), resolve);
	assert.deepEqual(maps.get(0)!.tuples, [{ first: WordCallRegister.First, count: WordCallRegister.Count }]);
	assert.equal(maps.get(2)!.tuples, undefined);
});

test('an SVC borrowing the incoming tuple retains it at earlier safe points, but not afterward', () => {
	const stop = { ...row(OpCode.SVC, 1), resumableSupervisorCall: true as const };
	const operandOnly = { ...stop, inlineSupervisorWindow: true as const };
	const rows = [operandOnly, stop, operandOnly];
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, {
		constPool: [], getClosureUpvalues: resolve, relocatedConstIndices: new Set(), closureWrittenRegisters: new Set(),
	});
	const maps = planCallRootMaps(rows, planWordFrame(rows, types, 2, 0, resolve), resolve);
	const tuple = [{ first: WordCallRegister.First, count: WordCallRegister.Count }];
	assert.deepEqual(maps.get(0)!.tuples, tuple);
	assert.deepEqual(maps.get(1)!.tuples, tuple);
	assert.equal(maps.get(2)!.tuples, undefined);
});

test('a resumable SVC invalidates its result lanes without losing unrelated word proofs', () => {
	const rows = [
		row(OpCode.K1, 0),
		row(OpCode.KSMI, 1, 9),
		row(OpCode.K0, 2),
		{ ...row(OpCode.SVC, 1, 2), resumableSupervisorCall: true as const },
		row(OpCode.MOV, 3, 0),
		row(OpCode.MOV, 4, 1),
		row(OpCode.MOV, 5, 2),
	];
	const context = { constPool: [], getClosureUpvalues: () => [], relocatedConstIndices: new Set<number>(), closureWrittenRegisters: new Set<number>() };
	const types = inferSsaValueTypes(rows, context);
	assert.deepEqual(types.instrUses[3].map(use => use.reg), [1, 2]);
	assert.deepEqual([4, 5, 6].map(index => types.operand(index, 'b')), [T.Integer, T.Any, T.Any]);
});
