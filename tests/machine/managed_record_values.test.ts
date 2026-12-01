import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { linkManagedTestSystem } from '../helpers/managed_system';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { runGuestToHalt } from '../helpers/cpu_execution';

const source = `
local gc<const> = require('kernel/gc_full')
record leaf
 x: i32
end
struct pair
 x: i32
 link: table
end
record owner
 n: i32
 flag: bool
 fraction: f32
 left: pair
 right: pair
 optional: leaf?
 payload: value
 history: table
end
bss result: u32[24]
bss evaluation: i32[1]
local next<const> = function(number: i32): i32
 evaluation[0] = evaluation[0] * 10 + number
 local garbage = {number}
 gc.collect_full()
 return number
end
local child<const> = leaf{x = 17}
local r<const> = owner{
 right = pair{x = next(1), link = {value = 11}},
 n = next(2),
 left = pair{x = next(3), link = {value = 33}},
 flag = true, fraction = 1.5, optional = child, payload = box(child), history = {4}
}
result[0] = evaluation[0]
result[1] = r.n
result[2] = blua32.tag(box(r.flag))
result[3] = blua32.payload(box(r.fraction))
r.left, r.right = r.right, r.left
result[4], result[5] = r.left.x, r.right.x
result[6], result[7] = r.left.link.value, r.right.link.value
r.left = r.left
result[8] = r.left.x
r.flag = false
result[9] = blua32.tag(box(r.flag))
r.fraction = f32(r.n)
result[10] = blua32.payload(box(r.fraction))
result[11] = i32(r.fraction)
result[12] = unbox<leaf>(r.payload).x
r.optional = nil
result[13], result[14] = blua32.tag(box(r.optional)), blua32.payload(box(r.optional))
local empty: leaf? = unbox<leaf?>(blua32.value_from_words(0xdeadbeef, 0))
result[15], result[16] = blua32.tag(box(empty)), blua32.payload(box(empty))
r.optional = child
result[17] = unbox<leaf>(box(r.optional)).x
r.payload = box(29)
result[18] = unbox<i32>(r.payload)
gc.collect_full()
result[19] = r.left.link.value + r.right.link.value + r.history[1]
result[20] = blua32.tag(box(r))
result[21] = blua32.payload(box(r))
result[22] = blua32.payload(box(child))
result[23] = unbox<leaf>(box(r.optional)).x
halt_until_irq
`;

for (const optLevel of [0, 3] as const) test(`managed record values preserve evaluation, inline copies and exact scalar encodings at O${optLevel}`, () => {
	const linked = linkManagedTestSystem(source, optLevel);
	const runtime = new Runtime({ systemRomBytes: writeTestBlua32Rom(linked), cartridgeSlots: [null, null], machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	runtime.boot();
	const { cpu, memory } = runtime.machine;
	runGuestToHalt(cpu, 30_000_000);
	const address = linked.layout.header.bssAddress + linked.object.sections.bss.symbols.find(symbol => symbol.name === 'module:main/bss:result')!.offset;
	const actual = Array.from({ length: 24 }, (_, i) => memory.readMappedWord(address + 4 * i));
	assert.deepEqual(actual.slice(0, 21), [123, 2, ValueTag.True, 0x3fc00000, 1, 3, 11, 33, 1, ValueTag.False,
		0x40000000, 2, 17, ValueTag.Nil, 0, ValueTag.Nil, 0, 17, 29, 48, ValueTag.Record]);
	assert.equal(actual[23], 17);
	const owner = actual[21], child = actual[22];
	assert.notEqual(owner, child);
	assert.equal(memory.readMappedWord(owner) & 0xffff00ff, ValueTag.Record);
	assert.equal(memory.readMappedWord(child) & 0xffff00ff, ValueTag.Record);
	assert.equal(memory.readMappedWord(owner + 12), 0);
	assert.equal(memory.readMappedWord(child + 12), 0);
	assert.equal(memory.readMappedWord(owner + 60), 0, 'tail padding is initialized');
	assert.equal(memory.readMappedWord(child + 20), 0, 'record alignment padding is initialized');
	assert.equal(memory.readMappedWord(owner + 20), 0, 'false uses the declared 0/1 word encoding');
	assert.notEqual(memory.readMappedWord(owner + 8), memory.readMappedWord(child + 8), 'nominal owners have distinct immutable descriptors');
});
