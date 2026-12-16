import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HISTORY_PAGE_BYTE_SHIFT, HISTORY_PAGE_BYTE_SIZE } from '../../machine/ts/machine/memory/history_pages';
import { Memory } from '../../machine/ts/machine/memory/memory';
import { RamHistory } from '../../machine/ts/machine/runtime/history/ram_history';
import { HEAP_PAGE_SIZE, RAM_BASE, RUNTIME_MANAGEMENT_SIZE } from '../../machine/ts/spec/bmsx/memory_map';

test('a heap without BSS can free and reuse its lowest large chunk', () => {
	const memory = new Memory({ systemRom: new Uint8Array(0), cartridge: null }, 2 * HEAP_PAGE_SIZE);
	const arena = memory.bindDlmalloc(HEAP_PAGE_SIZE);
	arena.reset(0, HEAP_PAGE_SIZE);
	// Keep the next chunk live so freeing the lowest one must use a tree bin.
	const next = arena.allocate(60, 0);
	const available = next - 8;
	assert.equal(arena.allocate(available - 4, 0), 0, 'offset zero is the null tree link');
	const bytes = available - 8 - 4;
	const first = arena.allocate(bytes, 0);
	assert.notEqual(first, 0);
	arena.free(first);
	assert.equal(arena.allocate(bytes, 0), first);
});

test('Wasm allocator uses the installed RAM extent and the normal rewind watches', () => {
	const ramBytes = 0x50000 + 16;
	const floor = 0;
	const limit = (ramBytes & -HEAP_PAGE_SIZE) - RUNTIME_MANAGEMENT_SIZE;
	const state = limit + 0x400;
	const init = { systemRom: new Uint8Array(0), cartridge: null };
	const source = new Memory(init, ramBytes);
	const watches = source.ramHistoryPages();
	assert.equal(source.ramData().byteLength, ramBytes);
	assert.equal(source.ramView.byteLength, ramBytes);
	assert.equal(source.ramWords.byteLength, ramBytes);
	assert.equal(source.ramFloats.byteLength, ramBytes);
	assert.equal(watches.pageData().length, (ramBytes + HISTORY_PAGE_BYTE_SIZE - 1) >>> HISTORY_PAGE_BYTE_SHIFT);

	source.setRamBusEnd(RAM_BASE + floor);
	const allocator = source.bindDlmalloc(state);
	allocator.reset(floor, limit);
	const history = new RamHistory();
	history.start(source);
	const before = history.capture(source, null);
	const offset = allocator.allocate(73, 1);
	assert.ok(offset >= floor && offset + 73 <= limit);
	assert.equal(allocator.isObject(offset), 1);
	const dirty = (address: number) => {
		const page = address >>> HISTORY_PAGE_BYTE_SHIFT;
		return watches.historyPageDirty(page, page + 1);
	};
	assert.equal(dirty(state), true, 'allocation state participates in rewind');
	assert.equal(dirty(offset), true, 'chunk header writes participate in rewind');
	assert.equal(dirty(0), false, 'unrelated public memory remains clean');
	const after = history.capture(source, before);
	history.restore(source, after, before);
	assert.equal(allocator.occupiedBytes(), 0);
	assert.equal(allocator.allocate(73, 1), offset);

	// The new instance receives only guest bytes, not their Wasm backing tail.
	const restored = new Memory(init, ramBytes);
	const second = restored.bindDlmalloc(state);
	restored.restoreSaveState(source.captureSaveState());
	assert.equal(second.floor(), floor);
	assert.equal(second.allocationBytes(offset), allocator.allocationBytes(offset));
	assert.equal(second.allocate(180, 0), allocator.allocate(180, 0));
	second.free(offset);
	assert.equal(allocator.isObject(offset), 1, 'instance storage is independent');
});
