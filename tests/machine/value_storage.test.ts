import { ValueTag } from '../../machine/ts/spec/blua32/value';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { VALUE_SLOT_BYTES, ValueStorage } from '../../machine/ts/machine/cpu/value_storage';

test('dense slots use one buffer of eight bytes per slot', () => {
	assert.equal(VALUE_SLOT_BYTES, 8);
	for (const count of [0, 1, 2, 3, 8, 127, 1024]) {
		const storage = new ValueStorage(count);
		assert.equal(storage.capacity, count);
		assert.equal(storage.byteLength, count * 8);
		assert.equal(storage.floats.buffer, storage.words.buffer);
		assert.deepEqual([...storage.words], Array(2 * count).fill(0));
		const views = [storage.words, storage.floats];
		storage.resize(count);
		assert.deepEqual([storage.words, storage.floats], views);
	}
});

test('integer word bits and the Float32 view share the payload word, not the tag word', () => {
	const storage = new ValueStorage(4);
	for (let i = 0; i < 4; ++i) storage.words[2 * i + 1] = ValueTag.Float;
	storage.words[0] = -1;
	storage.floats[2] = -0;
	storage.floats[4] = 16777217;
	storage.words[6] = 1;
	assert.equal(storage.words[0] | 0, -1);
	assert.equal(storage.words[2], 0x80000000);
	assert.equal(storage.words[4], 0x4b800000);
	assert.equal(storage.floats[6], 2 ** -149);
	assert.deepEqual([1, 3, 5, 7].map(i => storage.words[i]), Array(4).fill(ValueTag.Float));
});

test('growth and shrink preserve payload bits and tags; new slots are nil', () => {
	const words = [0, 0xffffffff, 0x80000000, 0x7fc00001, 0xffc00000, 0x7f800000, 0xff800000, 1, 0x007fffff, 0x3f800000, 0x4b800001];
	const storage = new ValueStorage(words.length);
	words.forEach((word, i) => { storage.words[2 * i] = word; storage.words[2 * i + 1] = ValueTag.Float; });
	storage.resize(19);
	for (let i = 0; i < 19; ++i) {
		assert.equal(storage.words[2 * i], i < words.length ? words[i] : 0);
		assert.equal(storage.words[2 * i + 1], i < words.length ? ValueTag.Float : ValueTag.Nil);
	}
	storage.resize(3); storage.resize(13);
	for (let i = 0; i < 13; ++i) assert.equal(storage.words[2 * i + 1], i < 3 ? ValueTag.Float : ValueTag.Nil);
	const view = storage.words;
	for (let i = 0; i < 10000; ++i) storage.clear(11, 2);
	assert.equal(storage.words, view);
	storage.resize(0); storage.clear(0, 0);
	assert.equal(storage.byteLength, 0);
});

function trace(): number[][] {
	const storage = new ValueStorage(17);
	const expected: [number, number][] = Array.from({ length: 32 }, () => [0, 0]);
	let seed = 0x12345678;
	for (let iteration = 0; iteration < 4096; ++iteration) {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
		const count = (seed >>> 24) % 6;
		const first = (seed >>> 8) % (storage.capacity - count + 1);
		switch (seed & 3) {
			case 0: case 1:
				for (let i = 0; i < count; ++i) {
					const tag = (first + i) & 1 ? ValueTag.Float : ValueTag.Integer, word = (0x7f800001 + iteration + i) >>> 0;
					storage.words[2 * (first + i)] = word; storage.words[2 * (first + i) + 1] = tag;
					expected[first + i] = [word, tag];
				}
				break;
			case 2:
				storage.clear(first, count);
				for (let i = 0; i < count; ++i) expected[first + i] = [0, 0];
				break;
			case 3: {
				const next = 6 + ((seed >>> 24) % 27);
				for (let i = Math.min(next, storage.capacity); i < 32; ++i) expected[i] = [0, 0];
				storage.resize(next); break;
			}
		}
		for (let i = 0; i < storage.capacity; ++i) assert.deepEqual([storage.words[2 * i], storage.words[2 * i + 1]], expected[i]);
	}
	return Array.from({ length: storage.capacity }, (_, i) => [storage.words[2 * i], storage.words[2 * i + 1]]);
}

test('4096 mixed storage operations agree with an independent slot model', () => { trace(); });

const nativeRunner = process.env.BMSX_VALUE_STORAGE_RUNNER;
test('C++ and TS execute the same slot values across writes, clears and resizes', { skip: !nativeRunner }, () => {
	const native = JSON.parse(execFileSync(nativeRunner!, ['--trace'], { encoding: 'utf8' }));
	assert.deepEqual(native, trace());
});
