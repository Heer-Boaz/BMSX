import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import * as v from '../../machine/ts/machine/cpu/value';
import { ValueTag, valueFromTag, valueTag, valuePayload, canonicalTableKey, hashCanonicalTableKey } from '../../machine/ts/spec/blua32/value';
import { ValueSlots } from '../../machine/ts/machine/cpu/value_slots';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeAD, writeAJ } from '../helpers/blua32';
import { formatFloatBits, formatInteger } from '../../machine/ts/common/number_format';
import { numberToF32Bits } from '../../machine/ts/common/float32';
import { scanNumeral } from '../../machine/ts/machine/cpu/numeral';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
function words(): number[] {
	const result = [0, 0x80000000, 1, 0x7fffff, 0x800000, 0x3f800000, 0x40000000,
		0x4b800000, 0x4b800001, 0x7f7fffff, 0xff7fffff, 0x7f800000, 0xff800000, 0x7fa12345, 0xffc00000];
	for (let exponent = 1; exponent < 255; ++exponent)
		for (const mantissa of [0, 1, 0x400000, 0x7fffff]) result.push((exponent << 23) | mantissa);
	let seed = 0xbadcafe;
	for (let i = 0; i < 16384; ++i) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; result.push(seed >>> 0); }
	return result;
}
test('numbers and references retain their words; primitive values depend only on their tag', () => {
	for (const word of words()) for (let tag = ValueTag.Integer; tag <= ValueTag.Thread; ++tag) {
		const value = valueFromTag(tag, word);
		assert.equal(valueTag(value), tag); assert.equal(valuePayload(value), word);
	}
	assert.notEqual(v.valueInteger(2), v.valueFloat(2)); assert.ok(v.valuesEqual(v.valueInteger(2), v.valueFloat(2)));
	assert.ok(!v.valuesEqual(v.valueInteger(16777217), v.valueFloat(16777216)));
	assert.ok(!v.valuesEqual(v.valueFloatBits(0x7fc00000), v.valueFloatBits(0x7fc00000)));
	assert.equal(canonicalTableKey(v.valueFloatBits(0xffa12345)), v.valueFloatBits(0xffa12345));
	assert.equal(hashCanonicalTableKey(v.valueInteger(2)), hashCanonicalTableKey(canonicalTableKey(v.valueFloat(2))));
	assert.ok(v.tableKeysEqual(v.valueInteger(0), v.valueFloatBits(0x80000000)));
	for (const tag of [ValueTag.Nil, ValueTag.False, ValueTag.True]) {
		const value = valueFromTag(tag, 73);
		assert.ok(v.valuesEqual(value, valueFromTag(tag)));
		assert.equal(v.isTruthy(value), tag === ValueTag.True);
	}
	assert.ok(v.tableKeysEqual(valueFromTag(ValueTag.True, 1), v.valueBool(true)));
	assert.equal(v.asBuiltinFunctionId(v.valueBuiltinFunction(0)), 0);
});

test('overlapping values and nested frame windows retain live numeric bits after growth', () => {
	const slots = new ValueSlots(17), borrowed = new ValueSlots(0);
	slots.setInteger(0, -1); slots.setFloatBits(1, 0xffa12345);
	borrowed.rebind(slots, 1, 5); assert.equal(borrowed.get(0), v.valueFloatBits(0xffa12345));
	borrowed.copyWithin(1, 0, 3); assert.equal(slots.get(2), v.valueFloatBits(0xffa12345));
	slots.resizeCapacity(29); assert.ok(v.isNil(slots.get(28)));
	const text = new Uint8Array(8);
	writeAD(text, 0, Bc.HALT, 0, 0);
	writeAJ(text, 1, Bc.JMP, 0, -2);
	const { cpu } = createTestSystemCpu(linkRawTestSystemBlua32({ text, functions: [{ firstWord: 0, wordCount: 2 }] }));
	const thread = cpu.rootThread, first = thread.currentFrame!;
	// The first frame's window starts above its control slots: make room for eight registers.
	thread.resizeStack(16); first.growRegisterWindow(8);
	first.registers.setFloatBits(3, 0xffc00000); thread.resizeStack(64);
	assert.equal(first.registers.get(3), v.valueFloatBits(0xffc00000));
	// A call rebinds the running view in place; the caller's registers stay on the stack.
	const firstBase = first.stackBase, second = thread.acquireFrame();
	second.bindWindow(firstBase + 4, 4);
	thread.enterFrame(second);
	second.registers.setInteger(0, 123); thread.resizeStack(96);
	assert.equal(second.registers.getInteger(0), 123); assert.equal(thread.stackRegisters.get(firstBase + 3), v.valueFloatBits(0xffc00000));
});

test('finite Float display reads back as the same number, including the sign of zero', () => {
	const bits = [...words(), numberToF32Bits(1234566.5), numberToF32Bits(1234567.5)];
	for (const word of bits) {
		if ((word & 0x7fffffff) >= 0x7f800000) continue;
		const text = formatFloatBits(word);
		assert.doesNotMatch(text, /[xX]/);  // Decimal display, not a hex literal.
		const read = scanNumeral(text);
		assert.ok(v.valuesEqual(read, v.valueFloatBits(word)), word.toString(16));
		if ((word & 0x7fffffff) === 0) assert.equal(numberToF32Bits(v.numberAsFloat(read)), word);
	}
	assert.equal(formatInteger(-2147483648), '-2147483648');
});

const runner = process.env.BMSX_VALUE32_RUNNER;
test('native and TS spell the same keys for compiled and live numeric strings', { skip: !runner }, () => {
	const bits = words();
	const input = bits.map(word => word.toString(16)).join('\n') + '\n';
	const actual = execFileSync(runner!, ['--vectors'], { input, encoding: 'utf8' }).trim().split('\n');
	assert.equal(actual.length, bits.length);
	for (let i = 0; i < bits.length; ++i) {
		const word = bits[i];
		assert.equal(actual[i], `${word | 0} ${formatFloatBits(word)}`, word.toString(16));
	}
});
