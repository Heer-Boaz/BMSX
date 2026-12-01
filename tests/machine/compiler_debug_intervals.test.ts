import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Blua32DebugValueKind as Kind, type Blua32DebugValueLocation, type Blua32DebugValueRange } from '../../machine/ts/spec/blua32/debug_value';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { buildProgramDebugPoints } from '../../toolchain/ts/lua/compiler/execution_points';
import type { Instruction } from '../../toolchain/ts/lua/compiler/optimizer';

const source = { path: 'intervals.lua', start: { line: 1, column: 1 }, end: { line: 2, column: 1 } };
const row = (op: OpCode, a: number, b = 0): Instruction => ({ op, a, b, c: 0, format: 'ABC', rkMask: 0, target: null });
// Definitions end a live interval; each later read makes the new value live.
// Equal physical offsets represent logical moves folded by window lowering.
const rows = [row(OpCode.K0, 0), row(OpCode.MOV, 1, 0), row(OpCode.MOV, 1, 0), row(OpCode.K0, 0),
	row(OpCode.K0, 0), row(OpCode.MOV, 1, 0), row(OpCode.MOV, 1, 0), row(OpCode.K0, 0),
	row(OpCode.MOV, 1, 0), row(OpCode.MOV, 1, 0), row(OpCode.K0, 0), row(OpCode.MOV, 1, 0)];
const offsets = [0, 1, 3, 4, 4, 6, 7, 9, 10, 12, 12, 14];
const expectedLive = [{ start: 1, end: 4 }, { start: 6, end: 9 }, { start: 10, end: 12 }, { start: 14, end: 15 }];
const scalar: Blua32DebugValueLocation = { kind: Kind.Scalar, registerIndex: 0, tag: ValueTag.Record, zeroIsNil: true };
const pair: Blua32DebugValueLocation = { kind: Kind.Pair, registerIndex: 0, tagRegisterIndex: 1 };
const boolean: Blua32DebugValueLocation = { kind: Kind.Boolean, registerIndex: 0 };
const nil: Blua32DebugValueLocation = { kind: Kind.Constant, tag: ValueTag.Nil, word: 0 };

function locate(facts: readonly Blua32DebugValueRange[]) {
	return buildProgramDebugPoints(rows, index => rows[index].op as OpCode, rows.map(() => source), offsets, 15,
		[{ argumentIndex: -1, name: 'live', isConst: false, registerIndex: 0, definition: source, scope: source, inlineCallSites: [] },
			{ argumentIndex: -1, name: 'unused', isConst: false, registerIndex: 2, definition: source, scope: source, inlineCallSites: [] }],
		3, () => [], [{ declarationIndex: 0, location: { inStack: true, index: 0 }, inlineCallSites: [] }],
		undefined, 8, undefined, undefined, new Map([[0, facts], [2, facts]]));
}

test('debug materializations intersect fragmented liveness without crossing gaps or folded instructions', () => {
	const points = locate([
		{ start: 0, end: 1, location: nil }, // touches the first live interval without overlapping it
		{ start: 1, end: 2, location: scalar },
		{ start: 2, end: 3, location: { ...scalar } }, // equal adjacent facts coalesce
		{ start: 3, end: 4, location: boolean }, // zero emitted words
		{ start: 4, end: 8, location: pair },
		{ start: 8, end: 9, location: boolean },
		{ start: 9, end: 10, location: pair }, // another zero-width physical fact
		{ start: 10, end: 11, location: nil }, // sits wholly in a liveness gap
		{ start: 11, end: 12, location: scalar },
	]);
	const expected = [
		{ start: 1, end: 4, location: { ...scalar, registerIndex: 8 } },
		{ start: 6, end: 9, location: { ...pair, registerIndex: 8, tagRegisterIndex: 9 } },
		{ start: 10, end: 12, location: { ...boolean, registerIndex: 8 } },
		{ start: 14, end: 15, location: { ...scalar, registerIndex: 8 } },
	];
	assert.deepEqual(points.localSlots[0].liveWordRanges, expectedLive);
	assert.deepEqual(points.localSlots[0].valueLocations, expected);
	assert.deepEqual(points.outerBindings[0].valueLocations, expected);
	assert.deepEqual(points.localSlots[1].valueLocations, [], 'an unused home never gains a debug value');
});

test('one materialization spanning several live intervals preserves every gap and exclusive endpoint', () => {
	const points = locate([{ start: 0, end: rows.length, location: nil }]);
	const expected = expectedLive.map(range => ({ ...range, location: nil }));
	assert.deepEqual(points.localSlots[0].valueLocations, expected);
	assert.deepEqual(points.outerBindings[0].valueLocations, expected);
});
