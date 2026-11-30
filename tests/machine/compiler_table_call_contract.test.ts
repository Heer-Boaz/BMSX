import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { CallOperation, TableOperation, ValueOperation } from '../../toolchain/ts/lua/compiler/ir_opcode';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';
import { allocateCallInputs, collectCallInputs } from '../../toolchain/ts/lua/compiler/optimizer/call_inputs';
import { cloneInstruction } from '../../toolchain/ts/lua/compiler/optimizer/instructions';
import { boundedReturnCount, inferSsaValueTypes, returnTypes, SsaValueType as T } from '../../toolchain/ts/lua/compiler/optimizer/value_types';
import type { Proto } from '../../toolchain/ts/lua/compiler/program';
import { planTableAccesses } from '../../toolchain/ts/lua/compiler/table_operations';

const row = (op: Instruction['op'], a: number, b = 0, c = 0): Instruction =>
	({ op, a, b, c, format: 'ABC', rkMask: 0, target: null });
const ret = (a: number) => row(CallOperation.Return, a, 2);
const context = { constPool: ['x', integerConstant(17)], relocatedConstIndices: new Set<number>(),
	closureWrittenRegisters: new Set<number>(), getClosureUpvalues: () => [] };

test('semantic table calls contribute receiver, key, value and growth inputs without probe expansion', () => {
	const rows = [
		row(OpCode.KSMI, 0, 100),
		row(ValueOperation.FromPayload, 1, 0, ValueTag.Table),
		{ ...row(TableOperation.SetField, 1, 0, -2), rkMask: 2, fieldGrowthSlots: 3, freshReceiver: true as const },
		row(TableOperation.GetField, 2, 1, 0),
		row(TableOperation.GetInteger, 3, 1, 1),
		ret(3),
	];
	const code = [{ instructions: rows }, { instructions: [row(CallOperation.Return, 0, 1)] }, { instructions: [ret(1)] }];
	const protos: Proto[] = [0, 4, 2].map(numParams => ({ entryPC: 0, codeLen: 0, numParams,
		isVararg: false, maxStack: 4, upvalueDescs: [], staticClosure: true }));
	const tableAccesses = code.map(({ instructions }) => planTableAccesses(instructions, {
		constants: context.constPool, optLevel: 3,
		assignment: { kind: 'proto', protoIndex: 1 }, indexTable: { kind: 'proto', protoIndex: 2 },
	}));
	const inputs: Uint16Array[] = [];
	const results: ReadonlyMap<number, Uint16Array>[] = [];
	allocateCallInputs(protos, code, index => tableAccesses[index], new Set([0, 1, 2]), new Set(), new Set([0]),
		target => target.kind === 'proto' ? target.protoIndex : undefined, () => [],
		(index, incomingTypes, sites, callResults, needsResult) => {
			const instructions = code[index].instructions;
			const types = inferSsaValueTypes(instructions, { ...context, incomingTypes, callResults });
			collectCallInputs(instructions, types, context.closureWrittenRegisters, sites);
			const count = needsResult ? boundedReturnCount(instructions, 'maximum') : undefined;
			return count === undefined ? undefined : returnTypes(instructions, types, count);
		},
		(index, incoming, outgoing) => { inputs[index] = incoming.slice(); results[index] = new Map(outgoing); });
	assert.deepEqual([...inputs[1]], [T.Table, T.String, T.Integer, T.Integer]);
	assert.deepEqual([...inputs[2]], [T.Table, T.Integer | T.String]);
	assert.deepEqual([...results[0].get(4)!], [T.Integer | T.String]);
	const analyzed = inferSsaValueTypes(rows, { ...context, incomingTypes: inputs[0], callResults: results[0] });
	assert.deepEqual([...returnTypes(rows, analyzed, 1)], [T.Any],
		'the own-hit result is not constrained by the conditional runtime callee alone');
	assert.deepEqual(tableAccesses[0].get(2)!.fallback.operands[3], { kind: 'integer', word: -4 });
});

test('table result refinement reaches arithmetic and call operands in the same analysis owner', () => {
	const rows = [row(TableOperation.GetInteger, 1, 0, 1), row(OpCode.MOV, 2, 1),
		{ ...row(OpCode.ADD, 3, 2, -2), rkMask: 2, languageArithmetic: true as const }, ret(3)];
	const types = inferSsaValueTypes(rows, { ...context, incomingTypes: new Uint16Array([T.Table]) });
	assert.deepEqual([...returnTypes(rows, types, 1)], [T.Number]);
	const previous = types.types.slice();
	const changed = types.refineTableResults(new Map([[0, T.Integer]]));
	assert.ok(changed.length > 0);
	assert.ok(changed.every(id => previous[id] !== types.types[id] && types.types[id] === T.Integer));
	assert.equal(types.operand(2, 'b'), T.Integer);
	assert.deepEqual([...returnTypes(rows, types, 1)], [T.Integer]);
	assert.deepEqual(types.refineTableResults(new Map([[0, T.Integer]])), []);
});

test('a table read cycle has no type proof until an independent table fact supplies one', () => {
	const rows = [row(TableOperation.GetInteger, 1, 0, 1), row(TableOperation.SetInteger, 0, 1, 1), ret(1)];
	const types = inferSsaValueTypes(rows, { ...context, incomingTypes: new Uint16Array([T.Table]) });
	assert.deepEqual([...returnTypes(rows, types, 1)], [T.Any]);
	assert.deepEqual(types.refineTableResults(new Map()), []);
	assert.deepEqual([...returnTypes(rows, types, 1)], [T.Any]);
});

test('cyclic type refinement discards old Float possibilities before publishing changes', () => {
	const rows = [row(TableOperation.GetInteger, 1, 0, 1), row(OpCode.MOV, 2, 1),
		row(OpCode.IEQ, 0, 3, 4), { ...row(OpCode.JMP, 0), format: 'AsBx' as const, target: 6 },
		{ ...row(OpCode.ADD, 2, 2, -2), rkMask: 2, languageArithmetic: true as const },
		{ ...row(OpCode.JMP, 0), format: 'AsBx' as const, target: 2 }, ret(2)];
	const types = inferSsaValueTypes(rows, context);
	assert.deepEqual([...returnTypes(rows, types, 1)], [T.Any]);
	types.refineTableResults(new Map([[0, T.Number]]));
	assert.deepEqual([...returnTypes(rows, types, 1)], [T.Number]);
	const previous = types.types.slice();
	const changed = types.refineTableResults(new Map([[0, T.Integer]]));
	assert.deepEqual([...returnTypes(rows, types, 1)], [T.Integer]);
	assert.ok(changed.length > 0);
	assert.ok(changed.every(id => previous[id] !== types.types[id] && types.types[id] === T.Integer));
	assert.deepEqual(types.refineTableResults(new Map([[0, T.Integer]])), []);
});

test('an unknown branch keeps its joined return contract when another branch narrows', () => {
	const rows = [row(TableOperation.GetInteger, 1, 0, 1), row(OpCode.IEQ, 0, 3, 4),
		{ ...row(OpCode.JMP, 0), format: 'AsBx' as const, target: 5 }, row(OpCode.MOV, 2, 1),
		{ ...row(OpCode.JMP, 0), format: 'AsBx' as const, target: 6 }, row(OpCode.MOV, 2, 5),
		row(OpCode.MOV, 6, 2), row(OpCode.MOV, 7, 6), ret(7)];
	const types = inferSsaValueTypes(rows, context);
	const changed = types.refineTableResults(new Map([[0, T.Integer]]));
	assert.deepEqual(new Set(changed), new Set([types.instrDefs[0][0].valueId, types.instrDefs[3][0].valueId]));
	assert.equal(types.operand(6, 'b'), T.Any);
	assert.deepEqual([...returnTypes(rows, types, 1)], [T.Any]);
});

test('FromWords preserves a semantic result proof without refining unrelated copies', () => {
	const rows = [row(OpCode.KSMI, 0, 0), row(OpCode.KSMI, 1, ValueTag.True),
		{ ...row(ValueOperation.FromWords, 2, 0, 1), valueResultType: T.Boolean }, ret(2)];
	const types = inferSsaValueTypes(rows, context);
	assert.deepEqual([...returnTypes(rows, types, 1)], [T.Boolean]);
	const unknown = [row(ValueOperation.FromWords, 2, 0, 1), { ...row(OpCode.MOV, 3, 2), valueResultType: T.Boolean }, ret(3)];
	assert.deepEqual([...returnTypes(unknown, inferSsaValueTypes(unknown, context), 1)], [T.Any]);
});

test('cloning a FromWords result preserves its language return contract', () => {
	const rows = [row(OpCode.KSMI, 0, 0), row(OpCode.KSMI, 1, ValueTag.True),
		{ ...row(ValueOperation.FromWords, 2, 0, 1), valueResultType: T.Boolean }, ret(2)];
	const copied = rows.map(cloneInstruction);
	assert.deepEqual([...returnTypes(copied, inferSsaValueTypes(copied, context), 1)], [T.Boolean]);
});

test('a live recursive component refines callers when only its result contract changes', () => {
	const load = (a: number, protoIndex: number): Instruction =>
		({ ...row(OpCode.LOADK, a), symbolicReloc: { kind: 'proto', protoIndex } });
	const call = (target: number) => [load(1, target), row(OpCode.MOV, 2, 0), row(CallOperation.Call, 1, 2, 2)];
	// The exported entry accepts every value, so both recursive formals stay
	// Any. B skips recursion at zero and returns Boolean on both branches;
	// A forwards B's result. Its settled result cannot rely on changed inputs.
	const code = [
		{ instructions: [...call(2), ...call(1), ret(1)] },
		{ instructions: [...call(2), ret(1)] },
		{ instructions: [row(OpCode.K0, 1), row(OpCode.IEQ, 1, 0, 1),
			{ ...row(OpCode.JMP, 0), format: 'AsBx' as const, target: 6 },
			load(1, 1), row(OpCode.K0, 2), row(CallOperation.Call, 1, 2, 2), row(OpCode.KTRUE, 1), ret(1)] },
	];
	const protos: Proto[] = code.map(() => ({ entryPC: 0, codeLen: 0, numParams: 1,
		isVararg: false, maxStack: 3, upvalueDescs: [], staticClosure: true }));
	const inputs: Uint16Array[] = [], results: ReadonlyMap<number, Uint16Array>[] = [];
	allocateCallInputs(protos, code, () => new Map(), new Set([0, 1, 2]), new Set([0]), new Set(),
		target => target.kind === 'proto' ? target.protoIndex : undefined, () => [],
		(index, incomingTypes, sites, callResults, needsResult) => {
			const rows = code[index].instructions;
			const types = inferSsaValueTypes(rows, { ...context, incomingTypes, callResults });
			collectCallInputs(rows, types, context.closureWrittenRegisters, sites);
			const count = needsResult ? boundedReturnCount(rows, 'maximum') : undefined;
			return count === undefined ? undefined : returnTypes(rows, types, count);
		},
		(index, incoming, outgoing) => { inputs[index] = incoming.slice(); results[index] = new Map(outgoing); });
	assert.deepEqual(inputs.map(input => [...input]), [[T.Any], [T.Any], [T.Any]]);
	assert.deepEqual([...results[0].get(5)!], [T.Boolean]);
	assert.deepEqual([...results[1].get(2)!], [T.Boolean]);
	assert.deepEqual([...results[2].get(5)!], [T.Boolean]);
});
