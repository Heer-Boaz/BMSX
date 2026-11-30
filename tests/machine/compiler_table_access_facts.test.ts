import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ValueMoveKind } from '../../machine/ts/spec/blua32/instruction_format';
import { MemoryAccessKind } from '../../machine/ts/spec/blua32/memory_access_kind';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { integerConstant } from '../../toolchain/ts/lua/number';
import { CallOperation, MemoryOperation, TableOperation } from '../../toolchain/ts/lua/compiler/ir_opcode';
import type { Instruction, OptimizationContext } from '../../toolchain/ts/lua/compiler/optimizer';
import { inferSsaValueTypes, SsaValueType as T } from '../../toolchain/ts/lua/compiler/optimizer/value_types';
import type { ProgramConstant, UpvalueDesc } from '../../toolchain/ts/lua/compiler/program';
import { analyzeTableAccesses } from '../../toolchain/ts/lua/compiler/table_access_facts';

const row = (op: Instruction['op'], a: number, b = 0, c = 0): Instruction =>
	({ op, a, b, c, format: 'ABC', rkMask: 0, target: null });
const jump = (target: number): Instruction => ({ ...row(OpCode.JMP, 0), format: 'AsBx', target });
const branch = () => row(OpCode.IEQ, 1, 8, 9);
const create = (a = 0, array = 1, hash = 0): Instruction[] => [row(OpCode.KSMI, a + 1, array), row(OpCode.KSMI, a + 2, hash),
	{ ...row(CallOperation.Call, a, 3, 2), tableConstructor: true, softwareResultTag: ValueTag.Table }];
const set = (table: number, index: number, value: number): Instruction => ({ ...row(TableOperation.SetInteger, table, index, -1 - value), rkMask: 2 });
const field = (table: number, key: number, value: number): Instruction => ({ ...row(TableOperation.SetField, table, key, -1 - value), rkMask: 2 });
const get = (table = 0, index = 1, destination = 2) => row(TableOperation.GetInteger, destination, table, index);
const done = () => row(CallOperation.Return, 0, 1);

function inspect(rows: Instruction[], constants: ProgramConstant[], extents: ReadonlyMap<number, number> = new Map(), captures: readonly UpvalueDesc[] = []) {
	const context: OptimizationContext = {
		currentFunctionId: 'fact-test', constPool: constants, constIndex: value => constants.push(value) - 1,
		relocatedConstIndices: new Set(extents.keys()), closureWrittenRegisters: new Set(), getClosureUpvalues: () => captures,
		getProtoMeta: () => ({ numParams: 0, isVararg: false, maxStack: 10, upvalueDescs: captures }),
		getProtoInstructionSet: () => null, getProtoFunctionId: () => 'capture',
	};
	const types = inferSsaValueTypes(rows, context);
	const owner = analyzeTableAccesses(rows, types, context, extents);
	return { types, owner, facts: owner.solve() };
}

test('a branch and bounded static store retain the constructor slot and tag', () => {
	const rows = [...create(), set(0, 1, 0), branch(), jump(9), row(OpCode.LOADK, 6, 1), row(OpCode.KSMI, 7, 99),
		row(OpCode.STORE_MEM_D, 7, 6, MemoryAccessKind.Word), get(), done()];
	const { facts } = inspect(rows, [integerConstant(17), integerConstant(0)], new Map([[1, 4]]));
	assert.deepEqual(facts.fixedSlots.get(9), { kind: 'array', index: 0, capacity: 1,
		tagMask: 1 << ValueTag.Integer, valueTag: ValueTag.Integer });
	assert.equal(facts.resultTypes.get(9), T.Integer);
});

for (const [name, values, mask, type] of [
	['same Integer tag', [integerConstant(17), integerConstant(29)], 1 << ValueTag.Integer, T.Integer],
	['two Boolean tags', [true, false], (1 << ValueTag.True) | (1 << ValueTag.False), T.Boolean],
	['different scalar tags', [true, integerConstant(29)], (1 << ValueTag.True) | (1 << ValueTag.Integer), T.Boolean | T.Integer],
	['reference and scalar tags', ['kept', integerConstant(29)], (1 << ValueTag.String) | (1 << ValueTag.Integer), T.String | T.Integer],
] as const) test(`a join preserves presence and location with ${name}`, () => {
	const rows = [...create(), branch(), jump(7), set(0, 1, 0), jump(8), set(0, 1, 1), get(), done()];
	const { facts } = inspect(rows, [...values]);
	assert.equal(facts.fixedSlots.get(8)?.tagMask, mask);
	assert.equal(facts.fixedSlots.get(8)?.valueTag, name === 'same Integer tag' ? ValueTag.Integer : undefined);
	assert.equal(facts.resultTypes.get(8), type);
});

test('local aliases share mutations across both arms of a branch', () => {
	const rows = [...create(), set(0, 1, 0), row(OpCode.MOV, 1, 0), branch(), jump(9), set(1, 1, 1), jump(10), set(0, 1, 2), get(), done()];
	const { facts } = inspect(rows, [integerConstant(17), true, false]);
	assert.equal(facts.fixedSlots.get(10)?.tagMask, (1 << ValueTag.True) | (1 << ValueTag.False));
	assert.equal(facts.resultTypes.get(10), T.Boolean);
});

test('loop-carried slot tags join with the zero-iteration path without losing layout', () => {
	const rows = [...create(), set(0, 1, 0), branch(), jump(8), set(0, 1, 1), jump(4), get(), done()];
	const { facts } = inspect(rows, [integerConstant(17), true]);
	assert.equal(facts.fixedSlots.get(8)?.tagMask, (1 << ValueTag.Integer) | (1 << ValueTag.True));
	assert.equal(facts.fixedSlots.get(6)?.storeTag, true);
	assert.equal(facts.fixedSlots.get(6)?.checkLength, undefined);
});

test('each allocation inside a loop starts with its own absent slots and length', () => {
	const rows = [row(OpCode.K0, 7), branch(), jump(9), ...create(), set(0, 1, 0), get(0, 1, 3), jump(1), done()];
	const { facts } = inspect(rows, [true]);
	assert.equal(facts.fixedSlots.get(6)?.lengthAfter, 1);
	assert.equal(facts.fixedSlots.get(7)?.valueTag, ValueTag.True);
});

test('an entry backedge cannot replace the external caller key with its loop constant', () => {
	// The caller may supply k=2 in r0. Both internal backedges supply1;
	// this SSA domain has no external entry argument in that header phi.
	const rows = [...create(4), { ...row(TableOperation.Set, 4, 0, -1), rkMask: 2 },
		branch(), jump(8), row(OpCode.KSMI, 0, 1), jump(0), row(OpCode.KSMI, 0, 1), jump(0)];
	const { facts } = inspect(rows, [true]);
	assert.equal(facts.fixedSlots.get(3), undefined, 'the first store may grow for key2 instead of storing into array slot0');
	assert.equal(facts.freshStores.size, 0);
});

test('a prior iteration alias is not the new allocation at the same constructor site', () => {
	const rows = [row(OpCode.KNIL, 0), branch(), jump(11), ...create(4), set(4, 1, 0),
		get(0, 1, 2), row(OpCode.MOV, 0, 4), row(OpCode.K1, 7), jump(1), done()];
	const { facts } = inspect(rows, [integerConstant(31)]);
	assert.equal(facts.fixedSlots.get(7), undefined);
	assert.equal(facts.resultTypes.get(7), undefined);
});

test('a joined length frontier retains a conditional update even for a present slot', () => {
	const rows = [...create(0, 2), set(0, 2, 0), set(0, 1, 0), branch(), jump(8), set(0, 2, 0), set(0, 2, 1), get(0, 2), done()];
	const { facts } = inspect(rows, [integerConstant(17), integerConstant(29)]);
	assert.equal(facts.fixedSlots.get(8)?.checkLength, true);
	assert.equal(facts.fixedSlots.get(8)?.lengthAfter, undefined);
	assert.equal(facts.fixedSlots.get(8)?.storeTag, undefined);
	assert.equal(facts.fixedSlots.get(9)?.valueTag, ValueTag.Integer);
});

test('deletion changes presence and tag independently of another array slot', () => {
	const rows = [...create(0, 2), set(0, 1, 0), set(0, 2, 0), branch(), jump(8), set(0, 1, 1), get(0, 1), get(0, 2, 3), done()];
	const { facts } = inspect(rows, [integerConstant(17), null]);
	assert.equal(facts.fixedSlots.get(8), undefined);
	assert.equal(facts.resultTypes.get(8), T.Integer | T.Nil);
	assert.equal(facts.fixedSlots.get(9)?.valueTag, ValueTag.Integer);
});

test('a one-slot hash retains its key location across scalar and Boolean tag joins', () => {
	const rows = [...create(0, 0, 1), field(0, 0, 1), branch(), jump(8), field(0, 0, 2), jump(9), field(0, 0, 3),
		row(TableOperation.GetField, 2, 0, 0), done()];
	const { facts } = inspect(rows, ['field', integerConstant(17), true, false]);
	assert.equal(facts.fixedSlots.get(3), undefined, 'the first insertion still publishes the key and collector edge');
	assert.equal(facts.fixedSlots.get(6)?.storeTag, true);
	assert.equal(facts.fixedSlots.get(9)?.kind, 'hash');
	assert.equal(facts.fixedSlots.get(9)?.tagMask, (1 << ValueTag.True) | (1 << ValueTag.False));
});

test('multi-slot hashes retain value types without inventing an interned-key slot', () => {
	const rows = [...create(0, 0, 2), field(0, 0, 2), field(0, 1, 3), branch(), jump(8), row(OpCode.K1, 7),
		row(TableOperation.GetField, 2, 0, 1), done()];
	const { facts } = inspect(rows, ['first', 'second', true, false]);
	assert.equal(facts.fixedSlots.get(8), undefined);
	assert.equal(facts.resultTypes.get(8), T.Boolean);
});

for (const [name, effect] of [
	['call', row(CallOperation.Call, 4, 1, 1)],
	['supervisor transfer', { ...row(OpCode.SVC, 4), resumableSupervisorCall: true }],
	['raw heap write', row(OpCode.STORE_MEM, 7, 6, MemoryAccessKind.Word)],
	['raw pair transfer', row(MemoryOperation.CopyPair, 6, 7)],
	['unknown receiver lookup', row(TableOperation.GetInteger, 2, 4, 1)],
	['pointer exposure', { ...row(OpCode.MOV, 2, 0), c: ValueMoveKind.Payload }],
] as const) test(`${name} invalidates the affected private proof across a join`, () => {
	const rows = [...create(), set(0, 1, 0), branch(), jump(7), effect, get(), done()];
	const { facts } = inspect(rows, [integerConstant(17)]);
	assert.equal(facts.fixedSlots.get(7), undefined);
	assert.equal(facts.resultTypes.get(7), undefined);
});

test('capturing an alias and publishing a table value both end ownership', () => {
	const captured = [...create(), set(0, 1, 0), row(OpCode.MOV, 1, 0), get(),
		{ ...row(OpCode.K1, 6), boundFunctionProto: 0 }, done()];
	assert.equal(inspect(captured, [integerConstant(17)], new Map(), [{ inStack: true, index: 1 }]).facts.fixedSlots.get(5), undefined);
	const published = [...create(), set(0, 1, 0), ...create(4), row(TableOperation.SetInteger, 4, 1, 0), get(), done()];
	assert.equal(inspect(published, [integerConstant(17)]).facts.fixedSlots.get(8), undefined);
});

test('a later constructor starts a new private lifetime after an opaque call', () => {
	const rows = [row(CallOperation.Call, 4, 1, 1), ...create(), set(0, 1, 0), get(), done()];
	assert.equal(inspect(rows, [integerConstant(17)]).facts.fixedSlots.get(5)?.valueTag, ValueTag.Integer);
});

test('a newly allocated table retains its epoch through a diamond after an escaped lookup', () => {
	const rows = [...create(), set(0, 1, 0), { ...row(OpCode.MOV, 2, 0), c: ValueMoveKind.Payload }, get(),
		...create(4), set(4, 1, 1), branch(), jump(14), set(4, 1, 1), jump(15), set(4, 1, 2), get(4, 1, 3), done()];
	const { facts } = inspect(rows, [integerConstant(17), true, false]);
	assert.equal(facts.fixedSlots.get(5), undefined);
	assert.equal(facts.fixedSlots.get(15)?.tagMask, (1 << ValueTag.True) | (1 << ValueTag.False));
});

for (const loop of [false, true]) test(`overlapping published lifetimes settle in ${loop ? 'a loop' : 'a straight line'}`, () => {
	// Two homes hold overlapping lifetimes; the constructor reuses r4..r6.
	// Publishing after each read keeps these allocations observable without
	// exposing the next table before the intervening lookup can affect it.
	const rows = [row(OpCode.LOADK, 2, 0)];
	const destination = loop ? 7 : 3, reads: number[] = [];
	if (loop) rows.push(row(OpCode.KSMI, 3, 2));
	const header = rows.length;
	let exit = -1;
	if (loop) { rows.push(row(OpCode.K0, 7), row(OpCode.IEQ, 1, 3, 7)); exit = rows.length; rows.push(jump(-1)); }
	const allocate = (object: number): void => {
		rows.push({ ...row(OpCode.LOADK, 4), symbolicReloc: { kind: 'proto', protoIndex: 0 } },
			...create(4), row(OpCode.MOV, object % 2, 4));
	};
	const publish = (object: number): void => {
		rows.push({ ...row(OpCode.MOV, destination, object % 2), c: ValueMoveKind.Payload },
			row(OpCode.STORE_MEM, destination, 2, MemoryAccessKind.Word));
	};
	const read = (object: number): void => { reads.push(rows.length); rows.push(get(object % 2, 1, destination)); };
	const objects = loop ? 256 : 1000;
	allocate(0); allocate(1); publish(0); read(0);
	for (let object = 2; object < objects; ++object) {
		allocate(object); read(object - 1); publish(object - 1);
	}
	read(objects - 1); publish(objects - 1);
	allocate(objects); rows.push(set(objects % 2, 1, 1));
	const restored = rows.length;
	rows.push(get(objects % 2, 1, destination)); publish(objects);
	if (loop) {
		rows.push({ ...row(OpCode.SUB, 3, 3, -3), rkMask: 2, languageArithmetic: true }, jump(header));
		rows[exit].target = rows.length;
	}
	rows.push(done());
	const { facts } = inspect(rows, [integerConstant(0), true, integerConstant(1)], new Map([[0, 4]]));
	for (const pc of reads) assert.equal(facts.resultTypes.get(pc), undefined, `the read at ${pc} follows an opaque overlapping lifetime`);
	assert.equal(facts.fixedSlots.get(restored)?.valueTag, ValueTag.True, 'a subsequent allocation starts a valid private lifetime');
});

test('refined read results feed later stores on the same local analysis owner', () => {
	const rows = [...create(0, 2), set(0, 1, 0), get(0, 1, 3), row(TableOperation.SetInteger, 0, 2, 3), get(0, 2, 4), done()];
	const { types, owner, facts } = inspect(rows, [integerConstant(17)]);
	assert.equal(facts.resultTypes.get(4), T.Integer);
	assert.equal(facts.fixedSlots.get(5), undefined);
	const changed = types.refineTableResults(facts.deltaResultTypes);
	assert.ok(changed.length > 0);
	const refined = owner.solve(changed);
	assert.equal(refined.fixedSlots.get(5)?.valueTag, ValueTag.Integer);
	assert.equal(refined.resultTypes.get(6), T.Integer);
});

for (const arithmetic of [false, true]) test(`a long read/store chain refines ${arithmetic ? 'numeric effects and ' : ''}slot facts through deltas`, () => {
	const slots = 1000;
	const rows = [...create(0, slots), set(0, 1, 0)];
	for (let index = 1; index < slots; ++index) {
		rows.push(get(0, index, 1));
		if (arithmetic) rows.push({ ...row(OpCode.ADD, 1, 1, -3), rkMask: 2, languageArithmetic: true });
		rows.push(row(TableOperation.SetInteger, 0, index + 1, 1));
	}
	const lastStore = rows.length - 1, lastRead = rows.length;
	rows.push(get(0, slots, 1), row(OpCode.LOADK, 2, 1),
		{ ...row(OpCode.MOV, 3, 0), c: ValueMoveKind.Payload }, row(OpCode.STORE_MEM, 3, 2, MemoryAccessKind.Word),
		row(CallOperation.Return, 1, 2));
	const { types, owner, facts: initial } = inspect(rows, [integerConstant(17), integerConstant(0), integerConstant(1)], new Map([[1, 4]]));
	let facts = initial, published = 0;
	for (;;) {
		published += facts.deltaResultTypes.size;
		const changed = types.refineTableResults(facts.deltaResultTypes);
		if (changed.length === 0) break;
		facts = owner.solve(changed);
	}
	assert.equal(facts.fixedSlots.get(lastRead)?.valueTag, ValueTag.Integer);
	assert.equal(facts.fixedSlots.get(lastStore)?.lengthAfter, slots);
	assert.equal(facts.fixedSlots.get(lastStore)?.checkLength, undefined);
	assert.ok(published <= slots * 2, 'the owner publishes only newly changed result proofs');
	assert.equal(types.types[types.instrDefs[lastRead].find(def => def.reg === 1)!.valueId], T.Integer);
});

test('refinement restores a loop effect component and discards its old unknown length', () => {
	const rows = [...create(0, 2), set(0, 1, 0), get(0, 1, 3), row(TableOperation.SetInteger, 0, 2, 3),
		branch(), jump(11), { ...row(OpCode.ADD, 4, 3, -2), rkMask: 2, languageArithmetic: true },
		row(TableOperation.SetInteger, 0, 2, 4), jump(6), get(0, 2, 5), set(0, 2, 0), done()];
	const { types, owner, facts: initial } = inspect(rows, [integerConstant(17), integerConstant(1)]);
	assert.equal(initial.fixedSlots.get(11), undefined, 'the unproved numeric effect initially interrupts the private epoch');
	let facts = initial;
	const proved = new Map<number, T>();
	for (;;) {
		for (const [pc, type] of facts.deltaResultTypes) {
			assert.equal(type & (proved.get(pc) ?? T.Any), type);
			proved.set(pc, type);
		}
		const changed = types.refineTableResults(facts.deltaResultTypes);
		if (changed.length === 0) break;
		facts = owner.solve(changed);
	}
	assert.equal(facts.fixedSlots.get(11)?.valueTag, ValueTag.Integer);
	assert.equal(facts.fixedSlots.get(12)?.checkLength, undefined, 'the cyclic length cell no longer retains its former unknown value');
	assert.equal(facts.fixedSlots.get(12)?.lengthAfter, undefined);
});

test('a contradicted tag guard keeps unreachable stores, lengths and numeric effects at bottom', () => {
	const rows = [...create(), set(0, 1, 0), ...create(4, 2), set(4, 2, 1), set(4, 1, 1), get(0, 1, 1),
		{ ...row(OpCode.MOV, 2, 1), c: ValueMoveKind.Tag }, { ...row(OpCode.IEQ, 0, 2, -3), rkMask: 2 }];
	const skip = rows.length; rows.push(jump(-1));
	const deadStore = rows.length; rows.push(row(TableOperation.SetInteger, 4, 2, 1));
	const deadRead = rows.length; rows.push(get(4, 2, 3),
		{ ...row(OpCode.ADD, 5, 3, -4), rkMask: 2, languageArithmetic: true }, row(TableOperation.SetInteger, 4, 2, 5));
	const joinedRead = rows.length; rows[skip].target = joinedRead;
	rows.push(get(4, 2, 6));
	const finalStore = rows.length; rows.push(set(4, 2, 1), done());
	const { types, owner, facts: initial } = inspect(rows, [true, integerConstant(17), integerConstant(ValueTag.Integer), integerConstant(1)]);
	let facts = initial;
	const proved = new Map<number, T>();
	for (;;) {
		for (const [pc, type] of facts.deltaResultTypes) {
			assert.equal(type & (proved.get(pc) ?? T.Any), type, `read at ${pc} must only narrow`);
			proved.set(pc, type);
		}
		const changed = types.refineTableResults(facts.deltaResultTypes);
		if (changed.length === 0) break;
		facts = owner.solve(changed);
	}
	assert.equal(types.operand(deadStore, 'c'), T.Unreached);
	assert.equal(facts.resultTypes.get(deadRead), T.Unreached);
	assert.equal(facts.fixedSlots.get(joinedRead)?.valueTag, ValueTag.Integer);
	assert.equal(facts.fixedSlots.get(finalStore)?.lengthAfter, 2);
	assert.equal(facts.fixedSlots.get(finalStore)?.checkLength, undefined);
});

test('another constructor can collect without changing a private strong table layout', () => {
	const rows = [...create(), set(0, 1, 0), ...create(4), set(4, 1, 1), get(), done()];
	const { facts } = inspect(rows, ['retained', true]);
	assert.equal(facts.fixedSlots.get(3), undefined, 'reference stores retain their barrier path');
	assert.ok(facts.freshStores.has(3));
	assert.equal(facts.fixedSlots.get(8)?.valueTag, ValueTag.String);
});

test('growth and dynamic keys invalidate capacity-dependent slot facts', () => {
	for (const write of [set(0, 2, 0), { ...row(TableOperation.Set, 0, 7, -1), rkMask: 2 }]) {
		const rows = [...create(), set(0, 1, 0), write, get(), done()];
		assert.equal(inspect(rows, [integerConstant(17)]).facts.fixedSlots.get(5), undefined);
	}
});

test('an out-of-bounds static store is not disjoint from heap aliases', () => {
	const rows = [...create(), set(0, 1, 0), row(OpCode.LOADK, 6, 1), row(OpCode.K1, 7),
		{ ...row(OpCode.STORE_MEM_D, 7, 6, MemoryAccessKind.Word), disp: 1 }, get(), done()];
	assert.equal(inspect(rows, [integerConstant(17), integerConstant(0)], new Map([[1, 4]])).facts.fixedSlots.get(7), undefined);
});

test('long branch chains preserve a sparse array fact without host recursion', () => {
	const rows = [...create(0, 100_000), set(0, 99_999, 0)];
	for (let i = 0; i < 2000; ++i) rows.push(branch(), jump(rows.length + 3), row(OpCode.K1, 7));
	const at = rows.length;
	rows.push(get(0, 99_999), done());
	assert.equal(inspect(rows, [integerConstant(17)]).facts.fixedSlots.get(at)?.index, 99_998);
});
