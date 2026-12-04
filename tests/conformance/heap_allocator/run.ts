import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HeapAllocator } from '../../../machine/ts/machine/cpu/heap_allocator';
import { Memory } from '../../../machine/ts/machine/memory/memory';
import { DYNAMIC_RAM_BASE, RAM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { cartridgeSlots } from '../../helpers/cartridge';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';

const native = process.argv[2] ?? nativeConformanceRunner('bmsx_heap_allocator_conformance_runner', {});
const memory = new Memory({ systemRom: new Uint8Array(0), cartridgeSlots: cartridgeSlots() }, PSX_MACHINE_SPEC.ramBytes);
const heap = new HeapAllocator(memory);
const handles = 48;
const addresses = new Uint32Array(handles);
const payloads: Uint8Array[] = Array.from({ length: handles }, () => new Uint8Array(0));
const script: string[] = [];
let seed = 0x5eed4ea9;
function next(bound: number): number {
	seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
	return (seed >>> 8) % bound;
}

// All workloads and expected bytes come from logical handles, never addresses,
// allocator padding or the behavior of another backend. Even at peak the live
// payloads fit comfortably (48 * 4096 bytes) on the selected machine.
function churn(steps: number): void {
	for (let step = 0; step < steps; ++step) {
		const id = next(handles), before = payloads[id], op = next(6);
		if (before.length === 0 || op < 3) {
			const bytes = 1 + next(4096);
			const cmd = before.length === 0 ? 'A' : bytes <= before.length ? 'T' : op === 1 ? 'P' : 'G';
			script.push(`${cmd} ${id} ${bytes}`);
			let addr = addresses[id];
			if (cmd === 'A') addr = heap.allocate(bytes, true);
			else if (cmd === 'G') addr = heap.resizeBacking(addr, bytes);
			else if (cmd === 'P') {
				const reserved = heap.reserveBacking(addr, bytes);
				assert.notEqual(reserved, 0);
				if (reserved !== addr) {
					assert.ok(reserved + bytes <= addr || addr + before.length <= reserved);
					for (let i = 0; i < before.length; ++i)
						memory.writeRamRecordByte(reserved + i, memory.readRamRecordByte(addr + i));
					heap.free(addr); addr = reserved;
				}
			}
			else heap.shrinkBacking(addr, bytes);
			assert.notEqual(addr, 0);
			assert.equal(addr & 7, 0);
			assert.ok(addr >= heap.floorAddress() && addr + bytes <= RAM_BASE + heap.managementOffset());
			for (let other = 0; other < handles; ++other) {
				if (id !== other && addresses[other] !== 0)
					assert.ok(addr + bytes <= addresses[other] || addresses[other] + payloads[other].length <= addr);
			}
			addresses[id] = addr;
			const retained = Math.min(before.length, bytes);
			const payload = new Uint8Array(bytes);
			payload.set(before.subarray(0, retained));
			// Check the retained prefix before initializing newly requested bytes.
			assert.deepEqual(memory.ramData().subarray(addr - RAM_BASE, addr - RAM_BASE + retained), payload.subarray(0, retained));
			const fill = next(256);
			script.push(`I ${id} ${retained} ${fill}`);
			payload.fill(fill, retained);
			for (let i = retained; i < bytes; ++i) memory.writeRamRecordByte(addr + i, fill);
			payloads[id] = payload;
		} else if (op === 3) {
			script.push(`F ${id}`);
			heap.free(addresses[id]); addresses[id] = 0; payloads[id] = new Uint8Array(0);
		} else {
			const offset = next(before.length), byte = next(256);
			script.push(`W ${id} ${offset} ${byte}`);
			memory.writeRamRecordByte(addresses[id] + offset, byte);
			before[offset] = byte;
		}
		if ((step & 127) === 127) checkPayloads();
	}
}

// Hash only initialized, live payload bytes, in logical handle order.
function checkPayloads(): void {
	let hash = 0x811c9dc5;
	for (let id = 0; id < handles; ++id) {
		const data = payloads[id], base = addresses[id] - RAM_BASE;
		if (data.length !== 0) assert.deepEqual(memory.ramData().subarray(base, base + data.length), data);
		for (const byte of data) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
	}
	script.push(`H ${hash}`);
}

heap.reset(DYNAMIC_RAM_BASE);
churn(1800); checkPayloads();
const saved = memory.captureSaveState(), savedAddresses = addresses.slice(), savedData = payloads.map(data => data.slice());
script.push('C');
const savedSeed = seed;
churn(600); checkPayloads();
script.push('U');
memory.restoreSaveState(saved); addresses.set(savedAddresses);
for (let id = 0; id < handles; ++id) payloads[id] = savedData[id];
checkPayloads();
seed = savedSeed;
churn(600); checkPayloads();
assert.ok(addresses.some(address => address !== 0));
assert.equal(heap.setFloor(RAM_BASE + heap.managementOffset()), false);
assert.equal(heap.allocate(PSX_MACHINE_SPEC.ramBytes, false), 0);
checkPayloads();
for (const address of addresses) if (address !== 0) heap.free(address);
assert.equal(heap.occupiedBytes(), 0);
assert.ok(heap.setFloor(RAM_BASE + heap.managementOffset()));
assert.equal(heap.allocate(8, false), 0);
assert.ok(heap.setFloor(DYNAMIC_RAM_BASE));
assert.notEqual(heap.allocate(2 * 1024 * 1024, true), 0);
script.push('M');
const directory = mkdtempSync(join(tmpdir(), 'bmsx-heap-allocator-'));
try {
	const path = join(directory, 'churn');
	writeFileSync(path, [`N ${handles}`, ...script].join('\n'));
	execFileSync(native, [path], { stdio: 'inherit' });
} finally {
	rmSync(directory, { recursive: true });
}
console.log('HEAP-ALLOCATOR-PARITY:PASS (live payloads, growth, non-overlap and rewind)');
