import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { writeLE32 } from '../../machine/ts/common/endian';
import { ValueTag, valueArray } from '../../machine/ts/machine/cpu/value';
import { Runtime } from '../../machine/ts/machine/runtime/runtime';
import { CART_ROM_BASE, RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { Blua32TypeRefKind as Kind } from '../../machine/ts/spec/blua32/type_format';
import { SuspendedGuestSession } from '../../ide/runtime/suspended_guest';
import type { LuaSourceRegistry } from '../../ide/runtime/source_registry';
import { RuntimeValueTree } from '../../ide/workbench/contrib/debugger/runtime_value_tree';
import { BehaviorRuntimeProperties, runtimeInspectionPropertiesEqual, type RuntimeInspectionProperty } from '../../ide/workbench/contrib/behavior_lens/runtime_properties';
import { createWorkbenchPropertyTree } from '../../ide/workbench/ui/property_tree';
import { setWorkbenchTreeCollapsed } from '../../ide/workbench/ui/tree_view';
import { cartridgeSlots } from '../helpers/cartridge';
import { arraySystemTypes, arrayType, managedTypeImage, namedType, scalarType } from '../helpers/managed_type_images';
import { createTestSystemImageRuntimeSourceState } from '../helpers/runtime_sources';
import { encodeRomToc } from '../../toolchain/ts/rompack/toc_encode';

const ARRAY_LENGTH = 65536;
const types = [...arraySystemTypes, arrayType(scalarType(Kind.Value), 8, 8, [{ offset: 0, kind: 255 }]),
	{ name: 'inspection.empty', descriptorKind: 5 as const, bodyBytes: 0, alignment: 1, stride: 0, fields: [], edges: [], exported: false },
	arrayType(namedType(Kind.Struct, 'inspection.empty'), 0, 1)];
function rom(base: number) {
	const image = managedTypeImage(types, base + 256), bytes = new Uint8Array(256 + image.bytes.length);
	writeLE32(bytes, 0, 0x58534d42); writeLE32(bytes, 4, 72); writeLE32(bytes, 32, 256); writeLE32(bytes, 36, image.bytes.length);
	const toc = encodeRomToc({ entries: [] });
	writeLE32(bytes, 16, 72); writeLE32(bytes, 20, toc.length); bytes.set(toc, 72);
	bytes.set(image.bytes, 256);
	return { bytes, ids: new Map(image.types.map(type => [type.name, type.address])) };
}
function fixture() {
	const system = rom(0), cart = rom(CART_ROM_BASE);
	const runtime = new Runtime({ systemRomBytes: system.bytes, cartridgeSlots: cartridgeSlots(cart.bytes, cart.bytes), machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	const memory = runtime.machine.memory, guest = new SuspendedGuestSession(runtime);
	const registry: LuaSourceRegistry = { records: [], path2lua: {}, module2lua: {}, entrySourcePath: '', projectRootPath: '', can_boot_from_source: false, revision: 0 };
	const sources = createTestSystemImageRuntimeSourceState(system.bytes, registry);
	const create = (domain: -1 | 0 | 1, name: string, length: number, offset = 0x10000) => {
		const array = RAM_BASE + offset, descriptor = (domain === -1 ? system.ids : cart.ids).get(name)!;
		memory.writeRamRecordWord(array, ValueTag.Array);
		memory.writeRamRecordWord(array + 8, domain === 1 ? (descriptor | 0x80000000) >>> 0 : descriptor);
		memory.writeRamRecordWord(array + 12, length);
		return array;
	};
	return { memory, guest, sources, create };
}

function largeArray(t: TestContext, inline: boolean) {
	const fixtureState = fixture(), { memory, create } = fixtureState;
	const stride = inline ? 16 : 4, width = inline ? 3 : 1;
	const array = create(inline ? -1 : 1, inline ? 'array<schema.chunk>' : 'array<i32>', ARRAY_LENGTH);
	for (let index = 0; index < ARRAY_LENGTH; ++index) {
		const payload = array + 16 + index * stride;
		memory.writeRamRecordWord(payload, index);
		if (inline) {
			memory.writeRamRecordWord(payload + 4, 0);
			memory.writeRamRecordWord(payload + 8, index + 10000);
			memory.writeRamRecordWord(payload + 12, ValueTag.Integer);
		}
	}
	const reads: number[] = [], readWord = memory.readRamRecordWord.bind(memory);
	t.mock.method(memory, 'readRamRecordWord', (address: number) => {
		if (address >= array + 16 && address < array + 16 + ARRAY_LENGTH * stride) reads.push(address);
		return readWord(address);
	});
	return { ...fixtureState, array, stride, width, reads,
		lastAddress: array + 16 + (ARRAY_LENGTH - 1) * stride + (inline ? 8 : 0),
		lastLabel: `[${ARRAY_LENGTH}]${inline ? '.payload' : ''}`,
		lastValue: String(ARRAY_LENGTH - 1 + (inline ? 10000 : 0)) };
}

function directChildren(document: readonly RuntimeInspectionProperty[], row: RuntimeInspectionProperty): RuntimeInspectionProperty[] {
	const result: RuntimeInspectionProperty[] = [], depth = row.depth!;
	for (let index = document.indexOf(row) + 1; index < document.length && document[index].depth! > depth; ++index)
		if (document[index].depth === depth + 1) result.push(document[index]);
	return result;
}

for (const inline of [false, true]) {
	test(`debugger opens bounded late pages of a 65536-element ${inline ? 'inline' : 'scalar'} array and rereads visible mutations`, t => {
		const { memory, guest, array, stride, width, reads, lastAddress, lastLabel, lastValue } = largeArray(t, inline);
		assert.equal(guest.records.fieldCount(array), ARRAY_LENGTH * width);
		assert.equal(reads.length, 0, 'descriptor counts do not inspect payloads');
		const tree = createWorkbenchPropertyTree(), view = new RuntimeValueTree(tree, guest);
		const refresh = () => { view.updateRoot(0, 'Values', valueArray(array), ''); view.finish(1); };
		refresh();
		const root = tree.roots[0], previewWords = reads.length;
		assert.ok(previewWords <= 6); assert.equal(root.children.length, 0);
		const expand = (node: typeof root) => { setWorkbenchTreeCollapsed(tree, tree.rows.indexOf(node), false); refresh(); };
		reads.length = 0; expand(root);
		assert.ok(root.children.length > 1 && root.children.length <= 128);
		assert.ok(root.children.every(page => page.children.length === 0 && page.expandable && page.element.value === ''));
		assert.equal(reads.length, previewWords, 'creating range rows reads no array elements');
		const outer = root.children.at(-1)!;
		reads.length = 0; expand(outer);
		assert.equal(outer.children.length, 128);
		assert.ok(outer.children.every(page => page.children.length === 0));
		assert.equal(reads.length, previewWords, 'opening an intermediate page reads no array elements');
		const page = outer.children.at(-1)!;
		reads.length = 0; expand(page);
		assert.equal(page.children.length, 128);
		assert.ok(reads.length <= 256 + previewWords);
		t.diagnostic(`Last page: ${ARRAY_LENGTH * width} fields, ${reads.length} payload words including ${previewWords} preview words, 128 visible fields.`);
		const lateStart = array + 16 + Math.floor((ARRAY_LENGTH * width - 128) / width) * stride;
		assert.ok(reads.every(address => address < array + 16 + Math.ceil(3 / width) * stride || address >= lateStart),
			'late pages skip all omitted middle elements');
		const last = page.children.at(-1)!;
		assert.equal(last.element.label, lastLabel); assert.equal(last.element.value, lastValue);
		const rows = tree.rows.slice();
		memory.writeRamRecordWord(lastAddress, -991); reads.length = 0; refresh();
		assert.equal(last.element.value, '-991'); assert.deepEqual(tree.rows, rows, 'visible rows retain their occurrence identities');
		assert.ok(reads.length <= 256 + previewWords);
		setWorkbenchTreeCollapsed(tree, tree.rows.indexOf(page), true);
		reads.length = 0; refresh(); assert.equal(reads.length, previewWords);
		memory.writeRamRecordWord(lastAddress, 1234);
		expand(page); assert.strictEqual(page.children.at(-1), last); assert.equal(last.element.value, '1234');
	});

	test(`behavior properties open bounded late pages of a 65536-element ${inline ? 'inline' : 'scalar'} array without page identities`, t => {
		const { memory, guest, sources, array, stride, width, reads, lastAddress, lastLabel, lastValue } = largeArray(t, inline);
		const properties = new BehaviorRuntimeProperties(sources, guest, undefined, 'summary');
		const refresh = () => { properties.begin(true); properties.field('instance', 'values', 'Values', valueArray(array)); return properties.finish(); };
		const document = refresh(), root = document[0];
		assert.equal(reads.length, 0); assert.equal(document.length, 1);
		const expand = (row: RuntimeInspectionProperty) => { row.expansion!.setExpanded(true); refresh(); };
		expand(root);
		const pages = directChildren(document, root);
		assert.ok(pages.length > 1 && pages.length <= 128);
		assert.ok(pages.every(page => page.identity === undefined && page.watchIdentity === undefined && page.valueTag === undefined && page.value === ''));
		assert.equal(reads.length, 0);
		const outer = pages.at(-1)!;
		expand(outer);
		const inner = directChildren(document, outer);
		assert.equal(inner.length, 128); assert.equal(reads.length, 0);
		const page = inner.at(-1)!;
		expand(page);
		const fields = directChildren(document, page);
		assert.equal(fields.length, 128); assert.ok(reads.length <= 256);
		t.diagnostic(`Last page: ${ARRAY_LENGTH * width} fields, ${reads.length} payload words, 128 visible fields.`);
		const lateStart = array + 16 + Math.floor((ARRAY_LENGTH * width - 128) / width) * stride;
		assert.ok(reads.every(address => address >= lateStart), 'no earlier elements are scanned or formatted');
		const last = fields.at(-1)!;
		assert.equal(last.label, lastLabel); assert.equal(last.value, lastValue);
		assert.strictEqual(last.identity!.parent, root.identity, 'page groups do not become guest path components');
		assert.equal(last.watchIdentity, undefined);
		const rows = document.slice();
		reads.length = 0; refresh(); assert.equal(properties.changed, false); assert.ok(reads.length <= 256);
		memory.writeRamRecordWord(lastAddress, -991); reads.length = 0; refresh();
		assert.equal(last.value, '-991'); assert.equal(last.valueChanged, true); assert.deepEqual(document, rows);
		assert.ok(reads.length <= 256);
		page.expansion!.setExpanded(false); reads.length = 0; refresh(); assert.equal(reads.length, 0);
		memory.writeRamRecordWord(lastAddress, 1234);
		expand(page); assert.strictEqual(directChildren(document, page).at(-1), last); assert.equal(last.value, '1234');
	});
}

test('empty arrays and maximum-length zero-stride arrays expose no invented children or payload reads', t => {
	const { memory, guest, sources, create } = fixture();
	const arrays = [create(-1, 'array<i32>', 0), create(1, 'array<inspection.empty>', 0x7fffffff, 0x10100)];
	const readWord = memory.readRamRecordWord.bind(memory), words: number[] = [];
	t.mock.method(memory, 'readRamRecordWord', (address: number) => { words.push(address); return readWord(address); });
	const tree = createWorkbenchPropertyTree(), view = new RuntimeValueTree(tree, guest);
	const properties = new BehaviorRuntimeProperties(sources, guest, undefined, 'summary');
	const refresh = () => {
		properties.begin();
		for (let index = 0; index < arrays.length; ++index) {
			view.updateRoot(index, `Array ${index}`, valueArray(arrays[index]), '');
			properties.field('instance', String(index), `Array ${index}`, valueArray(arrays[index]));
		}
		view.finish(arrays.length); return properties.finish();
	};
	const document = refresh();
	for (let index = 0; index < arrays.length; ++index) {
		assert.equal(guest.records.fieldCount(arrays[index]), 0);
		setWorkbenchTreeCollapsed(tree, tree.rows.indexOf(tree.roots[index]), false);
		document[index].expansion!.setExpanded(true);
	}
	refresh();
	assert.equal(document.length, arrays.length); assert.equal(tree.rows.length, arrays.length);
	assert.ok(tree.roots.every(root => root.children.length === 0));
	assert.ok(words.every(address => arrays.some(array => address >= array && address < array + 16)), 'only real managed headers are read');
});

function cyclicArrays() {
	const state = fixture(), { memory, create } = state;
	const array = create(0, 'array<value>', ARRAY_LENGTH), child = create(0, 'array<value>', 1, 0xc0000);
	for (const index of [ARRAY_LENGTH - 3, ARRAY_LENGTH - 2, ARRAY_LENGTH - 1]) {
		memory.writeRamRecordWord(array + 16 + index * 8, index === ARRAY_LENGTH - 1 ? array : child);
		memory.writeRamRecordWord(array + 20 + index * 8, ValueTag.Array);
	}
	memory.writeRamRecordWord(child + 16, array); memory.writeRamRecordWord(child + 20, ValueTag.Array);
	return { ...state, array };
}

test('debugger page groups preserve independent aliases and ancestor cycles', () => {
	const { guest, array } = cyclicArrays(), tree = createWorkbenchPropertyTree(), view = new RuntimeValueTree(tree, guest);
	const refresh = () => { view.updateRoot(0, 'Values', valueArray(array), ''); view.finish(1); };
	refresh();
	const expand = (node: typeof tree.roots[number]) => { setWorkbenchTreeCollapsed(tree, tree.rows.indexOf(node), false); refresh(); };
	let page = tree.roots[0];
	for (let level = 0; level < 3; ++level) { expand(page); if (level !== 2) page = page.children.at(-1)!; }
	const [left, right, cycle] = page.children.slice(-3);
	assert.notStrictEqual(left, right); assert.equal(left.element.value, right.element.value);
	assert.ok(left.expandable && right.expandable); assert.equal(cycle.expandable, false); assert.match(cycle.element.value, /\(cycle\)$/);
	expand(left);
	assert.equal(left.children.length, 1); assert.equal(right.children.length, 0);
	assert.equal(left.children[0].expandable, false); assert.match(left.children[0].element.value, /\(cycle\)$/);
	expand(right);
	assert.equal(right.children.length, 1); assert.notStrictEqual(right.children[0], left.children[0]);
});

test('behavior page groups retain distinct UI occurrences and real field paths for aliases and cycles', () => {
	const { guest, sources, array } = cyclicArrays(), properties = new BehaviorRuntimeProperties(sources, guest, undefined, 'summary');
	const refresh = () => {
		properties.begin(); properties.field('instance', 'left', 'Left', valueArray(array)); properties.field('instance', 'right', 'Right', valueArray(array));
		return properties.finish();
	};
	const document = refresh(), [rootLeft, rootRight] = document;
	const expand = (row: RuntimeInspectionProperty) => { row.expansion!.setExpanded(true); refresh(); };
	expand(rootLeft); expand(rootRight);
	const leftPage = directChildren(document, rootLeft).at(-1)!, rightPage = directChildren(document, rootRight).at(-1)!;
	assert.equal(leftPage.identity, undefined); assert.equal(rightPage.identity, undefined);
	assert.equal(runtimeInspectionPropertiesEqual(leftPage, rightPage), false, 'ordinary page occurrences have separate expansion state');
	assert.equal(runtimeInspectionPropertiesEqual(leftPage, leftPage), true);
	expand(leftPage); expand(rightPage);
	const leftInner = directChildren(document, leftPage).at(-1)!, rightInner = directChildren(document, rightPage).at(-1)!;
	expand(leftInner); expand(rightInner);
	const [left, right, cycle] = directChildren(document, leftInner).slice(-3), otherCycle = directChildren(document, rightInner).at(-1)!;
	assert.equal(cycle.expansion, undefined); assert.match(cycle.value, /\(cycle\)$/);
	assert.strictEqual(cycle.identity!.parent, rootLeft.identity); assert.strictEqual(otherCycle.identity!.parent, rootRight.identity);
	assert.equal(runtimeInspectionPropertiesEqual(cycle, otherCycle), false);
	expand(left);
	assert.equal(directChildren(document, left).length, 1); assert.equal(directChildren(document, right).length, 0);
	assert.equal(directChildren(document, left)[0].expansion, undefined); assert.match(directChildren(document, left)[0].value, /\(cycle\)$/);
	expand(right);
	assert.equal(directChildren(document, right).length, 1);
	assert.equal(runtimeInspectionPropertiesEqual(directChildren(document, left)[0], directChildren(document, right)[0]), false);
});
