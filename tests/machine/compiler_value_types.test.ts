import { capturedCallHomes, createCallTargetProof } from '../../toolchain/ts/lua/compiler/window_call_targets';
import { buildProgramDebugPoints } from '../../toolchain/ts/lua/compiler/execution_points';
import { windowOperandFrontiers } from '../../toolchain/ts/lua/compiler/window_operands';
import { NumericOperation, ValueOperation } from '../../toolchain/ts/lua/compiler/ir_opcode';
import { WordCallRegister } from '../../toolchain/ts/lua/compiler/call_abi';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { PROGRAM_STACK_ROOT_TAG_SHIFT } from '../../toolchain/ts/lua/compiler/program';
import { BASE_BX_BITS, ValueMoveKind } from '../../machine/ts/spec/blua32/instruction_format';
import { layoutPhysicalBranches, resolveStackMapContinuations } from '../../toolchain/ts/lua/compiler/physical_branch_layout';
import { collectCallInputs } from '../../toolchain/ts/lua/compiler/optimizer/call_inputs';
import { incomingTupleLifetime, planCallRootMaps } from '../../toolchain/ts/lua/compiler/optimizer/word_roots';
import { CallOperation } from '../../toolchain/ts/lua/compiler/ir_opcode';
import { BLUA32_STACK_MAP_PAIR_BIT } from '../../machine/ts/spec/blua32/image_format';
import { planWordFrame } from '../../toolchain/ts/lua/compiler/optimizer/word_frame';
import { planWordTagWrites } from '../../toolchain/ts/lua/compiler/optimizer/word_tags';
import { emitWordValuePayload, emitWordValueTag } from '../../toolchain/ts/lua/compiler/word_values';
import { selectWordNumericOperation, WordNumericConversion as C } from '../../toolchain/ts/lua/compiler/word_numeric';
import assert from 'node:assert/strict';
import test from 'node:test';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';
import { boundedReturnCount, returnTypes, inferSsaValueTypes, SsaValueType as T, wordValueWidth, WordValueWidth } from '../../toolchain/ts/lua/compiler/optimizer/value_types';

const row = (op: Instruction["op"], a: number, b = 0, target: number | null = null): Instruction =>
	({ op, a, b, c: 0, format: target === null ? 'ABC' : 'AsBx', rkMask: 0, target });

test('word tag demand drops unread integer tags but retains Boolean unboxing and capture writes', () => {
	const rows = [row(OpCode.KSMI, 0, 17), { ...row(OpCode.MOV, 1, 0), c: ValueMoveKind.Tag },
		row(OpCode.KTRUE, 0), row(OpCode.MOV, 2, 0), row(CallOperation.Return, 2, 2)];
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, { constPool: [], relocatedConstIndices: new Set(),
		closureWrittenRegisters: new Set(), getClosureUpvalues: resolve });
	const frame = planWordFrame(rows, types, 3, 0, resolve);
	const roots = planCallRootMaps(rows, frame, types, resolve, [4]);
	const tags = planWordTagWrites(rows, frame, types, resolve, roots);
	assert.equal(frame.widths[0], WordValueWidth.Pair);
	assert.deepEqual(roots.get(4)!.roots, [WordCallRegister.Callable | BLUA32_STACK_MAP_PAIR_BIT]);
	assert.equal(tags[0], 0);
	assert.equal(tags[2], 1);
	rows[3].boundFunctionProto = 0;
	const captures = () => [{ inStack: true, index: 0 }];
	const capturedTypes = inferSsaValueTypes(rows, { constPool: [], relocatedConstIndices: new Set(),
		closureWrittenRegisters: new Set(), getClosureUpvalues: captures });
	const captured = planWordFrame(rows, capturedTypes, 3, 0, captures);
	const capturedRoots = planCallRootMaps(rows, captured, capturedTypes, captures, [4]);
	const capturedTags = planWordTagWrites(rows, captured, capturedTypes, captures, capturedRoots);
	assert.equal(capturedTags[0], 1);
	assert.equal(capturedTags[2], 1);
});

test('pair roots demand both incoming tags even when only the payload is read after collection', () => {
	const rows = [row(OpCode.IEQ, 0, 2), row(OpCode.JMP, 0, 0, 4), row(OpCode.LOADK, 0),
		row(OpCode.JMP, 0, 0, 5), row(OpCode.KSMI, 0, 9), { ...row(CallOperation.Call, 4, 1), c: 1 },
		row(CallOperation.Varargs, 2, 2), { ...row(OpCode.MOV, 1, 0), c: ValueMoveKind.Payload }, row(CallOperation.Return, 1, 2)];
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, { constPool: ['retained'], relocatedConstIndices: new Set(),
		closureWrittenRegisters: new Set(), getClosureUpvalues: resolve });
	const frame = planWordFrame(rows, types, 5, 0, resolve);
	const roots = planCallRootMaps(rows, frame, types, resolve, [5, 8]);
	const tags = planWordTagWrites(rows, frame, types, resolve, roots);
	assert.equal(tags[2], 1);
	assert.equal(tags[4], 1);
	assert.deepEqual(roots.get(5)!.roots, [WordCallRegister.Callable | BLUA32_STACK_MAP_PAIR_BIT, frame.bases[0] | BLUA32_STACK_MAP_PAIR_BIT]);
	assert.deepEqual(roots.get(5)!.tuples, [{ first: WordCallRegister.ExtraLane, count: WordCallRegister.ExtraCount }]);
});

test('tag demand follows loop phis back to scalar definitions', () => {
	const rows = [row(OpCode.KSMI, 0, 5), row(OpCode.IEQ, 0, 2), row(OpCode.JMP, 0, 0, 5),
		row(OpCode.KTRUE, 0), row(OpCode.JMP, 0, 0, 1),
		{ ...row(OpCode.MOV, 1, 0), c: ValueMoveKind.Tag }, row(CallOperation.Return, 1, 2)];
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, { constPool: [], relocatedConstIndices: new Set(),
		closureWrittenRegisters: new Set(), getClosureUpvalues: resolve });
	const frame = planWordFrame(rows, types, 3, 0, resolve);
	const roots = planCallRootMaps(rows, frame, types, resolve, [6]);
	const tags = planWordTagWrites(rows, frame, types, resolve, roots);
	assert.equal(tags[0], 1);
	assert.equal(tags[3], 1);
});

test('copies into writable cells preserve the tags of joined scalar producers', () => {
	const rows = [{ ...row(OpCode.IEQ, 1, 0), c: -2, rkMask: 2 }, row(OpCode.JMP, 0, 0, 4),
		row(OpCode.KSMI, 1, 17), row(OpCode.JMP, 0, 0, 5), row(OpCode.LOADK, 1, 0),
		row(OpCode.MOV, 2, 1), { ...row(OpCode.MOV, 3, 2), c: ValueMoveKind.Tag }, row(CallOperation.Return, 3, 2)];
	const resolve = () => [], inputs = Uint16Array.of(T.Integer);
	const types = inferSsaValueTypes(rows, { constPool: [{ kind: 'float', word: 0x3fc00000 }, { kind: 'integer', word: 0 }],
		relocatedConstIndices: new Set(), closureWrittenRegisters: new Set([2]), incomingTypes: inputs, getClosureUpvalues: resolve });
	const frame = planWordFrame(rows, types, 4, 1, resolve, 0, inputs, true);
	const roots = planCallRootMaps(rows, frame, types, resolve, [7]);
	const tags = planWordTagWrites(rows, frame, types, resolve, roots);
	assert.equal(frame.widths[1], WordValueWidth.Pair);
	assert.equal(tags[2], 1, 'the Integer arm must publish its tag before the opaque cell copy');
	assert.equal(tags[4], 1, 'the Float arm must publish its tag before the opaque cell copy');
});

test('raw ALU results have Integer homes; explicit bitcasts create language Floats', () => {
	const inputs = Uint16Array.of(T.Integer, T.Integer);
	for (const op of [OpCode.FADD, OpCode.FSUB, OpCode.FMUL, OpCode.FDIV, OpCode.FNEG,
		OpCode.ITOF, OpCode.FTOI, OpCode.MOD, OpCode.FLOORDIV]) {
		const rows = [{ ...row(op, 2, 0), c: 1 },
			{ ...row(OpCode.MOV, 3, 2), c: ValueMoveKind.FloatFromBits }, row(CallOperation.Return, 2, 3)];
		const resolve = () => [];
		const types = inferSsaValueTypes(rows, { constPool: [], relocatedConstIndices: new Set(), incomingTypes: inputs,
			closureWrittenRegisters: new Set(), getClosureUpvalues: resolve });
		const frame = planWordFrame(rows, types, 4, 2, resolve, 0, inputs, true);
		assert.equal(frame.homeTypes[2], T.Integer);
		assert.equal(frame.homeTypes[3], T.Float);
		assert.deepEqual([...frame.widths], [1, 1, 1, 1]);
		assert.deepEqual([...frame.resultTypes!], [T.Integer, T.Float]);
	}
});

test('fixed firmware formals are raw words, not a type guarantee after an open capture writes them', () => {
	const code = [row(OpCode.MOV, 3, 0), row(OpCode.MOV, 4, 1), row(OpCode.MOV, 5, 2)];
	const facts = inferSsaValueTypes(code, {
		constPool: [], getClosureUpvalues: () => [], relocatedConstIndices: new Set(),
		closureWrittenRegisters: new Set([1]), incomingTypes: Uint16Array.of(T.Integer, T.Integer),
	});
	assert.deepEqual(code.map((_, i) => facts.operand(i, 'b')), [T.Integer, T.Any, T.Any]);
});

test('a writable captured formal cannot publish its entry type as a fixed return wire', () => {
	const rows = [row(CallOperation.Return, 0, 3)];
	const inputs = Uint16Array.of(T.Integer, T.Integer);
	const resolve = () => [];
	const analysis = inferSsaValueTypes(rows, { constPool: [], getClosureUpvalues: resolve,
		relocatedConstIndices: new Set(), closureWrittenRegisters: new Set([0]), incomingTypes: inputs });
	const frame = planWordFrame(rows, analysis, 2, 2, resolve, 0, inputs, true);
	assert.deepEqual(frame.resultTypes, Uint16Array.of(T.Any, T.Integer));
	assert.deepEqual(frame.resultWire!.widths, Uint8Array.of(2, 1));
});

test('an open cell exposes a function address but does not expose a neighbouring direct callable', () => {
	const rows: Instruction[] = [
		{ ...row(CallOperation.Call, 4, 1), boundFunctionProto: 7 },
		row(OpCode.LOADK, 1, 0), row(CallOperation.Call, 1, 1),
		row(OpCode.LOADK, 2, 0), row(CallOperation.Call, 2, 1),
	];
	const resolve = () => [{ inStack: true, index: 1 }];
	const captured = capturedCallHomes(rows, 5, resolve);
	assert.equal(createCallTargetProof(rows, 5, new Set(), resolve, captured).direct(1), -1);
	assert.equal(createCallTargetProof(rows, 5, new Set(), resolve, captured).direct(3), 4);
	rows[0].unknownFunctionBinding = true;
	assert.equal(createCallTargetProof(rows, 5, new Set(), resolve, capturedCallHomes(rows, 5, resolve)).direct(3), -1);
});

test('a branch in argument evaluation preserves the direct wire only for a single reaching callable', () => {
	const rows: Instruction[] = [
		{ ...row(OpCode.LOADK, 1), symbolicReloc: { kind: 'proto', protoIndex: 7 } },
		row(OpCode.IEQ, 0, 4), row(OpCode.JMP, 0, 0, 4), row(OpCode.K1, 2),
		row(CallOperation.Call, 1, 2),
	];
	const proof = () => createCallTargetProof(rows, 5, new Set([4]), () => [], undefined);
	assert.equal(proof().direct(0), 4);
	rows[3] = { ...row(OpCode.LOADK, 1), symbolicReloc: { kind: 'proto', protoIndex: 8 } };
	assert.equal(proof().direct(0), -1);
	assert.deepEqual(proof().joined(0)?.loads.slice().sort(), [0, 3]);
	rows[3] = row(OpCode.MOV, 2, 1); // Exposes the function as an ordinary argument.
	assert.equal(proof().direct(0), -1);
});

test('static calls join reaching argument types before clobbering the call window', () => {
	const code = [
		row(OpCode.K1, 2), row(OpCode.KTRUE, 3),
		{ ...row(CallOperation.Call, 1, 3), c: 1 },
		row(OpCode.KFALSE, 2),
		{ ...row(CallOperation.Call, 1, 2), c: 1 },
	];
	const captures = new Set<number>();
	const facts = inferSsaValueTypes(code, { constPool: [], getClosureUpvalues: () => [],
		relocatedConstIndices: new Set(), closureWrittenRegisters: captures });
	const first = { inputs: new Uint16Array(3).fill(T.Any), changed: false };
	const second = { inputs: new Uint16Array(3).fill(T.Any), changed: false };
	collectCallInputs(code, facts, captures, new Map([[2, first], [4, second]]));
	assert.deepEqual(Array.from(first.inputs), [T.Integer, T.Boolean, T.Nil]);
	assert.deepEqual(Array.from(second.inputs), [T.Boolean, T.Nil, T.Nil]);
});

test('sibling paths retain their own call inputs, joined returns and live root types', () => {
	const rows = [
		row(OpCode.LOADK, 0), { ...row(OpCode.IEQ, 1, 6), c: -2, rkMask: 2 },
		row(OpCode.JMP, 0, 0, 8), row(OpCode.KSMI, 0, 17), row(OpCode.MOV, 3, 0),
		{ ...row(CallOperation.Call, 2, 2), c: 1 }, row(OpCode.JMP, 0, 0, 12),
		row(OpCode.KFALSE, 0), row(OpCode.MOV, 3, 0),
		{ ...row(CallOperation.Call, 2, 2), c: 1 }, row(OpCode.JMP, 0, 0, 12),
		row(OpCode.KTRUE, 0), row(OpCode.MOV, 1, 0), row(CallOperation.Return, 1, 2),
	];
	const resolve = () => [], captured = new Set<number>();
	const types = inferSsaValueTypes(rows, { constPool: ['kept', { kind: 'integer', word: 0 }],
		relocatedConstIndices: new Set(), closureWrittenRegisters: captured, getClosureUpvalues: resolve });
	const integer = { inputs: Uint16Array.of(T.Any), changed: false };
	const string = { inputs: Uint16Array.of(T.Any), changed: false };
	collectCallInputs(rows, types, captured, new Map([[5, integer], [9, string]]));
	assert.deepEqual(integer.inputs, Uint16Array.of(T.Integer));
	assert.deepEqual(string.inputs, Uint16Array.of(T.String));
	assert.deepEqual(returnTypes(rows, types, 1), Uint16Array.of(T.Integer | T.String));
	const frame = planWordFrame(rows, types, 7, 0, resolve);
	const roots = planCallRootMaps(rows, frame, types, resolve, [5, 9]);
	const stringRoot = frame.bases[0] | ValueTag.String << PROGRAM_STACK_ROOT_TAG_SHIFT;
	assert.ok(!roots.get(5)!.roots.includes(stringRoot));
	assert.ok(roots.get(9)!.roots.includes(stringRoot));
});

test('long control-flow chains retain the final return type without host recursion', () => {
	const rows: Instruction[] = [];
	for (let block = 0; block < 6000; ++block) {
		rows.push(row(OpCode.KSMI, 0, block), row(OpCode.JMP, 0, 0, rows.length + 2));
	}
	rows.push(row(OpCode.MOV, 1, 0), row(CallOperation.Return, 1, 2));
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, { constPool: [], relocatedConstIndices: new Set(),
		closureWrittenRegisters: new Set(), getClosureUpvalues: resolve });
	assert.deepEqual(returnTypes(rows, types, 1), Uint16Array.of(T.Integer));
	const frame = planWordFrame(rows, types, 2, 0, resolve);
	assert.deepEqual(frame.widths, Uint8Array.of(WordValueWidth.Single, WordValueWidth.Single));
});

test('an operand-only fault does not erase the word contract on the successful path', () => {
	const code = [
		row(OpCode.IEQ, 0, 0),
		row(OpCode.JMP, 0, 0, 3),
		{ ...row(OpCode.SVC, 1, 3), inlineSupervisorWindow: true as const },
		row(OpCode.MOV, 4, 0),
	];
	const facts = inferSsaValueTypes(code, { constPool: [], getClosureUpvalues: () => [], relocatedConstIndices: new Set(),
		closureWrittenRegisters: new Set(), incomingTypes: Uint16Array.of(T.Integer) });
	assert.equal(facts.operand(3, 'b'), T.Integer);
});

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


test('direct formals and the continuation map share the same compact homes', () => {
	const incomingTypes = Uint16Array.of(T.Integer, T.Nil, T.Table, T.Any);
	const rows = [{ ...row(OpCode.SVC, 4), inlineSupervisorWindow: true as const, resumableSupervisorCall: true as const }, row(CallOperation.Return, 0, 5)];
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, { incomingTypes, constPool: [], getClosureUpvalues: resolve,
		relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	const frame = planWordFrame(rows, types, 5, 4, resolve, 0, incomingTypes, true);
	assert.deepEqual([...frame.widths.subarray(0, 4)], [1, 0, 1, 2]);
	const first = frame.scratch.firstLocal;
	assert.deepEqual(planCallRootMaps(rows, frame, types, resolve, [0]).get(0)!.roots, [
		WordCallRegister.Callable | BLUA32_STACK_MAP_PAIR_BIT,
		(first + 1) | (ValueTag.Table << PROGRAM_STACK_ROOT_TAG_SHIFT),
		(first + 2) | BLUA32_STACK_MAP_PAIR_BIT,
	]);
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
	assert.deepEqual(Array.from(frame.bases, lane => lane - WordCallRegister.FirstLocal), [0, 2, 3, 3, 5, 6]);
	assert.equal(frame.wordCount - WordCallRegister.FirstLocal, 8);
});


test('the binder roots unpublished captures; later maps retain only independently live homes', () => {
	const rows: Instruction[] = [
		{ ...row(CallOperation.Call, 2, 1), c: 1, boundFunctionProto: 0 },
		{ ...row(OpCode.K0, 2), op: CallOperation.Call, b: 1, c: 2, tableConstructor: true, softwareResultTag: ValueTag.Table },
		row(OpCode.MOV, 3, 2),
		{ ...row(OpCode.K0, 4), op: CallOperation.Call, b: 1, c: 2 },
		{ ...row(OpCode.K0, 3), op: CallOperation.Return, b: 3 },
	];
	const captures = () => [{ inStack: true, index: 1 }];
	const types = inferSsaValueTypes(rows, { constPool: [], getClosureUpvalues: () => [], relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	const frame = planWordFrame(rows, types, 5, 1, captures);
	const roots = planCallRootMaps(rows, frame, types, captures, [0, 1, 3]);
	assert.ok(roots.get(0)!.roots.includes(frame.bases[1] | BLUA32_STACK_MAP_PAIR_BIT));
	assert.deepEqual(roots.get(3)!.roots, [WordCallRegister.Callable | BLUA32_STACK_MAP_PAIR_BIT, frame.bases[3] | (ValueTag.Table << PROGRAM_STACK_ROOT_TAG_SHIFT)]);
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

for (const comparison of [NumericOperation.Equal, OpCode.IEQ]) test(`tag comparison ${comparison} narrows only the dominated edge and never a writable capture`, () => {
	const rows: Instruction[] = [
		{ ...row(OpCode.MOV, 1, 0), c: ValueMoveKind.Tag },
		{ ...row(comparison, 1, 1), c: -1, rkMask: 2 },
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

for (const comparison of [NumericOperation.Equal, OpCode.IEQ]) test(`a phi joins tag comparison ${comparison} with the replacement on the other path`, () => {
	const rows: Instruction[] = [
		{ ...row(OpCode.MOV, 1, 0), c: ValueMoveKind.Tag },
		{ ...row(comparison, 1, 1), c: -1, rkMask: 2 },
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
	const maps = planCallRootMaps(rows, frame, types, resolve, [1]);
	assert.deepEqual([...maps.keys()], [1]);
	assert.deepEqual(maps.get(1)!.roots,
		[WordCallRegister.Callable | BLUA32_STACK_MAP_PAIR_BIT, frame.bases[0] | BLUA32_STACK_MAP_PAIR_BIT]);
	assert.deepEqual(maps.get(1)!.tuples, [{ first: WordCallRegister.ExtraLane, count: WordCallRegister.ExtraCount }]);
});

test('one boxed home contributes a fixed string root or no root according to the continuation', () => {
	const svc = { ...row(OpCode.SVC, 2), inlineSupervisorWindow: true as const, resumableSupervisorCall: true as const };
	const rows = [row(OpCode.K0, 2), row(OpCode.LOADK, 0, 0), svc, row(OpCode.MOV, 1, 0),
		row(OpCode.K1, 0), svc, row(CallOperation.Return, 0, 2)];
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, { constPool: ['live'], getClosureUpvalues: resolve,
		relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	const frame = planWordFrame(rows, types, 3, 0, resolve);
	assert.equal(frame.widths[0], WordValueWidth.Pair);
	const maps = planCallRootMaps(rows, frame, types, resolve, [2, 5]);
	const callable = WordCallRegister.Callable | BLUA32_STACK_MAP_PAIR_BIT;
	assert.deepEqual(maps.get(2)!.roots, [callable, frame.bases[0] | ValueTag.String << PROGRAM_STACK_ROOT_TAG_SHIFT]);
	assert.deepEqual(maps.get(5)!.roots, [callable]);
});

test('a suspended capture store roots the value until the cell owns it', () => {
	const rows = [
		{ ...row(OpCode.K0, 0), op: CallOperation.WriteCapture },
		{ ...row(OpCode.K0, 0), op: CallOperation.Return, b: 1 },
	];
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, {
		constPool: [], getClosureUpvalues: resolve, relocatedConstIndices: new Set(), closureWrittenRegisters: new Set(),
	});
	const frame = planWordFrame(rows, types, 1, 1, resolve);
	const maps = planCallRootMaps(rows, frame, types, resolve, [0, 1]);
	const source = frame.bases[0] | BLUA32_STACK_MAP_PAIR_BIT;
	assert.ok(maps.get(0)!.roots.includes(source));
	assert.ok(!maps.get(1)!.roots.includes(source));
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
	const maps = planCallRootMaps(rows, planWordFrame(rows, types, 2, 0, resolve), types, resolve, [0, 2]);
	assert.deepEqual(maps.get(0)!.tuples, [{ first: WordCallRegister.ExtraLane, count: WordCallRegister.ExtraCount }]);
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
	const maps = planCallRootMaps(rows, planWordFrame(rows, types, 2, 0, resolve), types, resolve, [0, 1, 2]);
	const tuple = [{ first: WordCallRegister.ExtraLane, count: WordCallRegister.ExtraCount }];
	assert.deepEqual(maps.get(0)!.tuples, tuple);
	assert.deepEqual(maps.get(1)!.tuples, tuple);
	assert.equal(maps.get(2)!.tuples, undefined);
});

test('a context-replacing SVC kills reaching values at the transfer, not before it', () => {
	const rows = [
		row(OpCode.K1, 2), row(OpCode.MOV, 3, 2),
		row(OpCode.SVC, 0, 1), row(OpCode.MOV, 4, 2),
		row(OpCode.KFALSE, 2), row(OpCode.MOV, 5, 2),
	];
	const types = inferSsaValueTypes(rows, { constPool: [], getClosureUpvalues: () => [],
		relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	assert.deepEqual([1, 3, 5].map(i => types.operand(i, 'b')), [T.Integer, T.Any, T.Boolean]);
});

test('a resumable SVC defines raw result words independently of the operand tags', () => {
	const rows = [
		row(OpCode.K1, 0),
		row(OpCode.KTRUE, 1),
		row(OpCode.KNIL, 2),
		{ ...row(OpCode.SVC, 1, 2), resumableSupervisorCall: true as const },
		row(OpCode.MOV, 3, 0),
		row(OpCode.MOV, 4, 1),
		row(OpCode.MOV, 5, 2),
	];
	const context = { constPool: [], getClosureUpvalues: () => [], relocatedConstIndices: new Set<number>(), closureWrittenRegisters: new Set<number>() };
	const types = inferSsaValueTypes(rows, context);
	assert.deepEqual(types.instrUses[3].map(use => use.reg), [1, 2]);
	assert.deepEqual([4, 5, 6].map(index => types.operand(index, 'b')), [T.Integer, T.Integer, T.Integer]);
});

test('only the String view of a returned supervisor word is a root across the next call', () => {
	const rows = [
		row(OpCode.K1, 0),
		{ ...row(OpCode.SVC, 0, 1), inlineSupervisorWindow: true as const, resumableSupervisorCall: true as const },
		{ ...row(ValueOperation.FromPayload, 1, 0), c: ValueTag.String },
		{ ...row(CallOperation.Call, 2, 1), c: 1 },
		row(CallOperation.Return, 0, 3),
	];
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, { constPool: [], getClosureUpvalues: resolve,
		relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	const frame = planWordFrame(rows, types, 3, 0, resolve);
	assert.deepEqual([...frame.widths.slice(0, 2)], [WordValueWidth.Single, WordValueWidth.Single]);
	assert.deepEqual(planCallRootMaps(rows, frame, types, resolve, [3]).get(3)!.roots,
		[WordCallRegister.Callable | BLUA32_STACK_MAP_PAIR_BIT, frame.bases[1] | (ValueTag.String << PROGRAM_STACK_ROOT_TAG_SHIFT)]);
});

test('a nested call may reuse dead locals below its callable, but not a live home', () => {
	const rows = [
		{ ...row(CallOperation.Call, 5, 3), c: 2 },
		row(OpCode.MOV, 1, 3),
		{ ...row(CallOperation.Return, 1, 2), c: 0 },
	];
	const plan = windowOperandFrontiers(rows, 8, () => [], false, false);
	assert.equal(plan.frontiers.get(0), 4);
});

test('a statically typed direct return occupies one reference lane in its caller', () => {
	const rows: Instruction[] = [
		{ ...row(CallOperation.Call, 1, 1), c: 3, directResultTypes: Uint16Array.of(T.Table) },
		{ ...row(OpCode.SVC, 3), inlineSupervisorWindow: true, resumableSupervisorCall: true },
		row(CallOperation.Return, 1, 2),
	];
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, { constPool: [], getClosureUpvalues: resolve,
		relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	const frame = planWordFrame(rows, types, 4, 0, resolve);
	assert.equal(frame.scalarResult, T.Table);
	assert.equal(frame.widths[2], WordValueWidth.NoWord); // the second requested return is nil
	// The callable and result share register 1. Force a single-Table
	// definition in a separate home so its map doesn't inherit callable bits.
	const copy: Instruction[] = [...rows.slice(0, 1), row(OpCode.MOV, 4, 1), rows[1], row(CallOperation.Return, 4, 2)];
	const analysis = inferSsaValueTypes(copy, { constPool: [], getClosureUpvalues: resolve,
		relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	const caller = planWordFrame(copy, analysis, 5, 0, resolve);
	assert.equal(caller.widths[4], WordValueWidth.Single);
	assert.deepEqual(planCallRootMaps(copy, caller, analysis, resolve, [2]).get(2)!.roots,
		[WordCallRegister.Callable | BLUA32_STACK_MAP_PAIR_BIT, caller.bases[4] | (ValueTag.Table << PROGRAM_STACK_ROOT_TAG_SHIFT)]);
});

test('continuation liveness follows the emitted payload and tag lanes, not the logical register bias', () => {
	const range = { path: 'pair.lua', start: { line: 1, column: 1 }, end: { line: 1, column: 10 } };
	const rows = [{ ...row(OpCode.MOV, 2, 1), resumeRange: range }];
	const resolve = () => [];
	const types = inferSsaValueTypes(rows, { constPool: [], getClosureUpvalues: resolve,
		relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	const frame = planWordFrame(rows, types, 3, 2, resolve, 3, Uint16Array.of(T.Nil, T.Any));
	const retained = new Map<number, readonly number[]>([[0, []]]);
	const points = buildProgramDebugPoints(rows, () => OpCode.MOV, [range], [0], 2,
		[{ argumentIndex: 1, name: 'x', isConst: false, registerIndex: 1, definition: range, scope: range, inlineCallSites: [] }],
		3, resolve, [], undefined, frame.scratch.firstLocal, retained, frame);
	const source = [frame.bases[1], frame.bases[1] + 1];
	assert.deepEqual(points.resumePoints[0].liveRegisters, source);
	assert.deepEqual(points.resumePoints[0].uses, source);
	assert.deepEqual(points.resumePoints[0].defs, [frame.bases[2], frame.bases[2] + 1]);
	assert.deepEqual(retained.get(0), source);
	assert.equal(points.localSlots[0].registerIndex, source[0]);
});

test('a runtime closure descriptor uses canonical incoming pair homes even at a closed direct call', () => {
	const resolve = () => [];
	const rows = [{ ...row(CallOperation.Call, 2, 2), c: 2, unknownFunctionBinding: true as const }];
	const types = inferSsaValueTypes(rows, { constPool: [], getClosureUpvalues: resolve,
		relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	const frame = planWordFrame(rows, types, 4, 2, resolve, 0, Uint16Array.of(T.Table, T.Integer), true);
	assert.deepEqual([...frame.bases.slice(0, 2)], [WordCallRegister.FirstLocal, WordCallRegister.FirstLocal + 2]);
	assert.deepEqual([...frame.widths.slice(0, 2)], [2, 2]);
});

test('a direct return signature distinguishes zero results, fixed pairs and open tuples', () => {
	const resolve = () => [];
	for (const [operand, count] of [[1, 0], [3, 2], [0, undefined]] as const) {
		const rows = [row(CallOperation.Return, 0, operand)];
		const types = inferSsaValueTypes(rows, { constPool: [], getClosureUpvalues: resolve,
			relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
		assert.equal(planWordFrame(rows, types, 2, 2, resolve).resultCount, count);
	}
});

test('a proved callee result reaches a second return without assuming a formal or a wire layout', () => {
	const context = { constPool: [], getClosureUpvalues: () => [], relocatedConstIndices: new Set(), closureWrittenRegisters: new Set<number>() };
	const leaf = [row(OpCode.K1, 2), row(CallOperation.Return, 2, 2)];
	const result = returnTypes(leaf, inferSsaValueTypes(leaf, context), 1);
	assert.deepEqual(result, Uint16Array.of(T.Integer));
	const caller = [{ ...row(CallOperation.Call, 1, 1), c: 2 }, row(CallOperation.Return, 1, 2)];
	assert.deepEqual(returnTypes(caller, inferSsaValueTypes(caller, context), 1), Uint16Array.of(T.Any));
	assert.deepEqual(returnTypes(caller, inferSsaValueTypes(caller, { ...context, callResults: new Map([[0, result]]) }), 1), result);
});

test('an incoming tuple survives a loop backedge but is not retained on a disjoint call path', () => {
	const rows = [row(OpCode.IEQ, 0, 1), row(OpCode.JMP, 0, 0, 5),
		{ ...row(CallOperation.Call, 2, 1), c: 1 }, row(CallOperation.Varargs, 2, 2),
		row(OpCode.JMP, 0, 0, 2), { ...row(CallOperation.Call, 2, 1), c: 1 },
		row(CallOperation.Return, 0, 1)];
	assert.deepEqual(Array.from(incomingTupleLifetime(rows)!), [1, 0, 1, 1, 1, 0, 0]);
});

test('an activation that transfers control to the kernel cannot promise its authored result wire', () => {
	const resolve = () => [];
	for (const inlineSupervisorWindow of [false, true]) {
		const rows = [{ ...row(OpCode.SVC, 0), inlineSupervisorWindow: inlineSupervisorWindow ? true as const : undefined },
			row(OpCode.K1, 0), row(CallOperation.Return, 0, 2)];
		const types = inferSsaValueTypes(rows, { constPool: [], getClosureUpvalues: resolve,
			relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
		const frame = planWordFrame(rows, types, 1, 0, resolve);
		assert.equal(frame.resultCount, inlineSupervisorWindow ? 1 : undefined);
		assert.equal(frame.scalarResult, inlineSupervisorWindow ? T.Integer : undefined);
	}
});

test('direct call inference preserves mixed result ordinals and nil padding', () => {
	const context = { constPool: [], getClosureUpvalues: () => [], relocatedConstIndices: new Set(),
		closureWrittenRegisters: new Set<number>() };
	// The first formal is unknown. Its neighbours have independent proofs.
	const leaf = [row(OpCode.K1, 1), row(OpCode.KTRUE, 2), row(CallOperation.Return, 0, 4)];
	const leafTypes = inferSsaValueTypes(leaf, context);
	const signature = returnTypes(leaf, leafTypes, 3);
	for (const closed of [false, true]) {
		const frame = planWordFrame(leaf, leafTypes, 3, 1, context.getClosureUpvalues, 0, Uint16Array.of(T.Any), closed);
		const start = frame.scratch.firstLocal;
		assert.deepEqual(frame.resultWire, { bases: Uint32Array.of(start, start + 2, start + 3),
			widths: Uint8Array.of(2, 1, 1), homeTypes: signature });
	}
	assert.deepEqual(signature, Uint16Array.of(T.Any, T.Integer, T.Boolean));
	const caller = [{ ...row(CallOperation.Call, 3, 2), c: 5 }, row(CallOperation.Return, 3, 5)];
	const reaching = inferSsaValueTypes(caller, { ...context, callResults: new Map([[0, signature]]) });
	assert.deepEqual(returnTypes(caller, reaching, 4), Uint16Array.of(T.Any, T.Integer, T.Boolean, T.Nil));
});

test('short returns nil-pad caller type facts without promising a fixed physical result count', () => {
	const rows = [row(OpCode.K1, 0), row(OpCode.KTRUE, 1), row(OpCode.IEQ, 0, 2),
		row(OpCode.JMP, 0, 0, 5), row(CallOperation.Return, 0, 2), row(CallOperation.Return, 0, 3)];
	const types = inferSsaValueTypes(rows, { constPool: [], getClosureUpvalues: () => [],
		relocatedConstIndices: new Set(), closureWrittenRegisters: new Set() });
	assert.equal(boundedReturnCount(rows, 'fixed'), undefined);
	assert.equal(boundedReturnCount(rows, 'maximum'), 2);
	assert.deepEqual(returnTypes(rows, types, 2), Uint16Array.of(T.Integer, T.Boolean | T.Nil));
});
