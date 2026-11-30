import { nativeHeapReference } from '../helpers/native_heap/reference';
import { runGuestToHalt } from '../helpers/cpu_execution';
import { hashText } from '../../machine/ts/common/hash';
import assert from 'node:assert/strict';
import test from 'node:test';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { INSTRUCTION_BYTES, writeInstruction } from '../../machine/ts/spec/blua32/instruction_format';
import {
	BLUA32_STRING_HASH_OFFSET, BLUA32_STRING_LENGTH_OFFSET, BLUA32_STRING_NEXT_OFFSET,
	BLUA32_STRING_RECORD_HEADER_SIZE, BLUA32_STRING_RECORD_KIND,
} from '../../machine/ts/spec/blua32/image_format';
import { MAIN_RAM_SIZE, RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { linkRawTestSystemBlua32 } from '../helpers/blua32';
import { createTestHeapServiceCpu } from '../helpers/heap_service_system';
import { createCartlibProgramHarness } from '../helpers/cartlib_cpu';
import { internStringSliceReference } from '../helpers/string_slice_reference';
import { HEAP_STRING_METADATA_OFFSET } from '../helpers/firmware_heap_layout';

test('BIOS string.sub normalizes inclusive byte bounds without decoding the input', () => {
	const { cpu, cart, images } = createCartlibProgramHarness(`
bss completed: u32
bss raw: u8[300]
raw[254] = 255
raw[255] = 0
raw[256] = 128
raw[257] = 195
local s<const> = string.from_bytes(raw, 300)
local span<const> = string.char(255,0,128,195)
local function before(a,b) return a < b end
assert(before(s .. 'a', s .. 'b') and not before(s,s))
assert(string.sub(s,255,258) == span)
assert(string.sub(s,-46,-43) == span)
assert(string.sub(s,255.75,258.9) == span)
assert(string.sub(s,256,256) == string.char(0))
assert(string.sub(s,0,1000) == s and string.sub(s,nil) == s)
assert(string.sub(s,258,255) == '' and string.sub(s,1,0) == '')
local loaded<const> = assert(load('return function(a,b) return a < b, b <= a, a .. b end'))()
local ordered, reverse_ordered, joined = loaded(s, s .. 'a')
assert(ordered and not reverse_ordered and joined == s .. s .. 'a')
local done<const>: *u32 = completed
*done = 1
halt_until_irq
`, { optLevel: 3 });
	runGuestToHalt(cpu, 10_000_000);
	assert.equal(cpu.captureRuntimeState().hardHalted, false);
	const done = images.cartImage.header.bssAddress + cart.bss.symbols.find(symbol => symbol.name.endsWith('/bss:completed'))!.offset;
	assert.equal(cpu.memory.readRamRecordWord(done), 1);
});

const portCode = new Uint8Array(INSTRUCTION_BYTES);
writeInstruction(portCode, 0, OpCode.HALT, 0, 0, 0);
const portImage = linkRawTestSystemBlua32({ text: portCode, functions: [{ firstWord: 0, wordCount: 1, maxStack: 4 }] });

test('RAM String reads and intern probes wrap at the physical seam', () => {
	const { cpu } = createTestHeapServiceCpu(portImage, CpuExecutionBackend.Interpreter);
	const memory = cpu.memory, pool = nativeHeapReference(cpu).stringPool;
	const bytes = 'wrapRAM!\x00\xf7xyz';
	pool.intern(bytes);
	const mirror = RAM_BASE + 2 * MAIN_RAM_SIZE - 24;
	memory.writeRamRecordWord(mirror, BLUA32_STRING_RECORD_KIND);
	memory.writeRamRecordWord(mirror + BLUA32_STRING_LENGTH_OFFSET, 0xffc0000d);
	memory.writeRamRecordWord(mirror + BLUA32_STRING_HASH_OFFSET, hashText(bytes));
	for (let i = 0; i < bytes.length; ++i) memory.writeRamRecordByte(mirror + BLUA32_STRING_RECORD_HEADER_SIZE + i, bytes.charCodeAt(i));
	assert.equal(pool.byteLength(mirror), 13);
	assert.equal(pool.bytes(mirror), bytes);
	assert.equal(pool.byteAt(mirror, 8), 0);
	assert.equal(pool.byteAt(mirror, 9), 0xf7);
	for (const start of [6, 9]) {
		const slice = internStringSliceReference(pool, mirror, start, 4), expected = bytes.slice(start, start + 4);
		assert.equal(pool.bytes(slice), expected);
		assert.equal(pool.find(expected), slice, 'ordinary interning and slicing hash the same bytes');
		assert.equal(internStringSliceReference(pool, mirror, start, 4), slice, 'slice lookup compares the same physical span');
	}
	const metadata = nativeHeapReference(cpu).heapAllocator.managementOffset() + HEAP_STRING_METADATA_OFFSET;
	const count = memory.readRamRecordWord(metadata + 4);
	const bucket = memory.readRamRecordWord(metadata) + 4 * (hashText(bytes) & (count - 1));
	memory.writeRamRecordWord(mirror + BLUA32_STRING_NEXT_OFFSET, memory.readRamRecordWord(bucket));
	memory.writeRamRecordWord(bucket, mirror);
	assert.equal(pool.find(bytes), mirror);
});
