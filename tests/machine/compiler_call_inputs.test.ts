import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { CallOperation } from '../../toolchain/ts/lua/compiler/ir_opcode';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';
import { allocateCallInputs, collectCallInputs } from '../../toolchain/ts/lua/compiler/optimizer/call_inputs';
import { boundedReturnCount, inferSsaValueTypes, returnTypes, SsaValueType as T } from '../../toolchain/ts/lua/compiler/optimizer/value_types';
import type { Proto } from '../../toolchain/ts/lua/compiler/program';

const row = (op: Instruction['op'], a: number, b = 0, c = 0): Instruction =>
	({ op, a, b, c, format: 'ABC', rkMask: 0, target: null });
const load = (a: number, protoIndex: number): Instruction =>
	({ ...row(OpCode.LOADK, a), symbolicReloc: { kind: 'proto', protoIndex } });
const call = (target: number) => [load(1, target), row(OpCode.MOV, 2, 0), row(CallOperation.Call, 1, 2, 2)];
const ret = (a: number) => row(CallOperation.Return, a, 2);

function inferInputs(escaped: ReadonlySet<number>, referenced = false, deadEscape = false) {
	// 2 and 3 form a closed recursive component that also calls identity.
	// Its untyped formals must not affect the live Integer caller unless
	// that component has a real entry or an observed function reference.
	const code = [
		{ instructions: [row(OpCode.KSMI, 0, 7), ...call(1), ...(referenced ? [load(0, 2)] : []), ret(1)] },
		{ instructions: [ret(0)] },
		{ instructions: [...call(1), ...call(3), ...(deadEscape ? [load(0, 1)] : []), ret(1)] },
		{ instructions: [...call(2), ret(1)] },
	];
	const protos: Proto[] = code.map((_, i) => ({ entryPC: 0, codeLen: 0, numParams: i === 0 ? 0 : 1,
		isVararg: false, maxStack: 3, upvalueDescs: [], staticClosure: true }));
	const inputs: Uint16Array[] = [], results: ReadonlyMap<number, Uint16Array>[] = [];
	const context = { constPool: [], relocatedConstIndices: new Set<number>(), closureWrittenRegisters: new Set<number>(),
		getClosureUpvalues: () => [] };
	allocateCallInputs(protos, code, () => new Map(), new Set([0, 1, 2, 3]), escaped, new Set([0]),
		symbol => symbol.kind === 'proto' ? symbol.protoIndex : undefined, () => [],
		(index, incomingTypes, sites, callResults, needsResult) => {
			const rows = code[index].instructions;
			const types = inferSsaValueTypes(rows, { ...context, incomingTypes, callResults });
			collectCallInputs(rows, types, context.closureWrittenRegisters, sites);
			const count = needsResult ? boundedReturnCount(rows, 'maximum') : undefined;
			return count === undefined ? undefined : returnTypes(rows, types, count);
		},
		(index, incoming, returns) => { inputs[index] = incoming.slice(); results[index] = new Map(returns); });
	return { inputs, results };
}

test('unreachable closed caller components do not widen a live scalar signature', () => {
	for (const deadEscape of [false, true]) {
		const { inputs, results } = inferInputs(new Set(), false, deadEscape);
		assert.equal(inputs[1][0], T.Integer);
		assert.deepEqual([...results[0].get(3)!], [T.Integer]);
		assert.equal(inputs[2][0], T.Any, 'retaining an unused prototype does not invent an entry contract');
	}
});

test('an exported or referenced caller component retains its unknown input contract', () => {
	for (const { inputs } of [inferInputs(new Set([2])), inferInputs(new Set(), true)])
		assert.equal(inputs[1][0], T.Any);
});
