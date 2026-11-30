import { readLE16, readLE32, writeLE16, writeLE32 } from '../../../machine/ts/common/endian';
import {
	BLUA32_STACK_MAP_TERMINAL_LINK, BLUA32_STACK_MAP_ENTRIES_OFFSET, BLUA32_STACK_MAP_ENTRY_COUNT_OFFSET, BLUA32_STACK_MAP_ENTRY_SIZE,
	BLUA32_STACK_MAP_LINK_PLUS_ONE_OFFSET, BLUA32_STACK_MAP_LENT_DELTA_OFFSET, BLUA32_STACK_MAP_PC_OFFSET, BLUA32_STACK_MAP_ROOT_COUNT_OFFSET, BLUA32_STACK_MAP_ROOT_LIST_OFFSET,
	BLUA32_STACK_MAP_ROOT_SLOT_SIZE, BLUA32_STACK_MAP_ROOT_SLOTS_OFFSET,
	BLUA32_STACK_MAP_PAIR_BIT, BLUA32_STACK_MAP_ROOT_COUNT_MASK, BLUA32_STACK_MAP_HAS_TUPLES, BLUA32_STACK_MAP_TUPLE_COUNT_SIZE,
	BLUA32_STACK_MAP_TUPLE_SIZE, BLUA32_STACK_MAP_TUPLE_FIRST_OFFSET, BLUA32_STACK_MAP_TUPLE_COUNT_OFFSET,
} from '../../../machine/ts/spec/blua32/image_format';
import { PROGRAM_STACK_ROOT_TAG_SHIFT, type ProgramStackMap, type ProgramStackMapTuple } from '../lua/compiler/program';

export function encodeBlua32StackMaps(maps: readonly ProgramStackMap[]): Uint8Array {
	let size = BLUA32_STACK_MAP_ENTRIES_OFFSET + maps.length * BLUA32_STACK_MAP_ENTRY_SIZE;
	const lists = new Map<string, { offset: number; roots: readonly number[]; tuples: readonly ProgramStackMapTuple[]; knownCount: number }>();
	const offsets = new Uint32Array(maps.length);
	for (let i = 0; i < maps.length; ++i) {
		const { roots, tuples = [] } = maps[i];
		let key = roots.join(',');
		for (const tuple of tuples) key += `;${tuple.first},${tuple.count}`;
		const prior = lists.get(key);
		if (prior !== undefined) {
			offsets[i] = prior.offset;
			continue;
		}
		offsets[i] = size;
		let knownCount = 0;
		for (const root of roots) if (!(root & BLUA32_STACK_MAP_PAIR_BIT)) ++knownCount;
		lists.set(key, { offset: size, roots, tuples, knownCount });
		size += BLUA32_STACK_MAP_ROOT_SLOTS_OFFSET + roots.length * BLUA32_STACK_MAP_ROOT_SLOT_SIZE + ((knownCount + 1) & ~1);
		if (tuples.length) size += BLUA32_STACK_MAP_TUPLE_COUNT_SIZE + tuples.length * BLUA32_STACK_MAP_TUPLE_SIZE;
	}
	const bytes = new Uint8Array(size);
	writeLE32(bytes, BLUA32_STACK_MAP_ENTRY_COUNT_OFFSET, maps.length);
	for (let i = 0, entry = BLUA32_STACK_MAP_ENTRIES_OFFSET; i < maps.length; ++i, entry += BLUA32_STACK_MAP_ENTRY_SIZE) {
		writeLE32(bytes, entry + BLUA32_STACK_MAP_PC_OFFSET, maps[i].pcOffset);
		writeLE32(bytes, entry + BLUA32_STACK_MAP_ROOT_LIST_OFFSET, offsets[i]);
		const { linkLane, lentDelta } = maps[i];
		writeLE16(bytes, entry + BLUA32_STACK_MAP_LINK_PLUS_ONE_OFFSET, maps[i].terminal ? BLUA32_STACK_MAP_TERMINAL_LINK : linkLane === undefined ? 0 : linkLane + 1);
		writeLE16(bytes, entry + BLUA32_STACK_MAP_LENT_DELTA_OFFSET, lentDelta ?? 0);
	}
	for (const { offset, roots, tuples, knownCount } of lists.values()) {
		writeLE16(bytes, offset + BLUA32_STACK_MAP_ROOT_COUNT_OFFSET,
			roots.length | (tuples.length ? BLUA32_STACK_MAP_HAS_TUPLES : 0));
		let cursor = offset + BLUA32_STACK_MAP_ROOT_SLOTS_OFFSET;
		let kind = cursor + roots.length * BLUA32_STACK_MAP_ROOT_SLOT_SIZE;
		for (const root of roots) {
			writeLE16(bytes, cursor, root);
			cursor += BLUA32_STACK_MAP_ROOT_SLOT_SIZE;
			if (!(root & BLUA32_STACK_MAP_PAIR_BIT)) bytes[kind++] = root >>> PROGRAM_STACK_ROOT_TAG_SHIFT;
		}
		cursor += (knownCount + 1) & ~1;
		if (tuples.length) {
			writeLE16(bytes, cursor, tuples.length);
			cursor += BLUA32_STACK_MAP_TUPLE_COUNT_SIZE;
			for (const tuple of tuples) {
				writeLE16(bytes, cursor + BLUA32_STACK_MAP_TUPLE_FIRST_OFFSET, tuple.first);
				writeLE16(bytes, cursor + BLUA32_STACK_MAP_TUPLE_COUNT_OFFSET, tuple.count);
				cursor += BLUA32_STACK_MAP_TUPLE_SIZE;
			}
		}
	}
	return bytes;
}

export function readBlua32StackMap(bytes: Uint8Array, tableOffset: number, pcOffset: number): { roots: Uint32Array; tuples: ProgramStackMapTuple[]; terminal?: boolean; linkLane?: number; lentDelta?: number } | undefined {
	let lo = 0, hi = readLE32(bytes, tableOffset + BLUA32_STACK_MAP_ENTRY_COUNT_OFFSET);
	const entries = tableOffset + BLUA32_STACK_MAP_ENTRIES_OFFSET;
	while (lo < hi) {
		const middle = (lo + hi) >>> 1;
		const entry = entries + middle * BLUA32_STACK_MAP_ENTRY_SIZE;
		const pc = readLE32(bytes, entry + BLUA32_STACK_MAP_PC_OFFSET);
		if (pc === pcOffset) {
			const list = tableOffset + readLE32(bytes, entry + BLUA32_STACK_MAP_ROOT_LIST_OFFSET);
			const header = readLE16(bytes, list + BLUA32_STACK_MAP_ROOT_COUNT_OFFSET);
			const roots = new Uint32Array(header & BLUA32_STACK_MAP_ROOT_COUNT_MASK);
			let cursor = list + BLUA32_STACK_MAP_ROOT_SLOTS_OFFSET;
			let kind = cursor + roots.length * BLUA32_STACK_MAP_ROOT_SLOT_SIZE;
			for (let i = 0; i < roots.length; ++i, cursor += BLUA32_STACK_MAP_ROOT_SLOT_SIZE) {
				const root = readLE16(bytes, cursor);
				roots[i] = root & BLUA32_STACK_MAP_PAIR_BIT ? root : root | (bytes[kind++] << PROGRAM_STACK_ROOT_TAG_SHIFT);
			}
			cursor = (kind + 1) & ~1;
			const tuples = new Array<ProgramStackMapTuple>(
				header & BLUA32_STACK_MAP_HAS_TUPLES ? readLE16(bytes, cursor) : 0,
			);
			cursor += BLUA32_STACK_MAP_TUPLE_COUNT_SIZE;
			for (let i = 0; i < tuples.length; ++i, cursor += BLUA32_STACK_MAP_TUPLE_SIZE) {
				tuples[i] = { first: readLE16(bytes, cursor + BLUA32_STACK_MAP_TUPLE_FIRST_OFFSET),
					count: readLE16(bytes, cursor + BLUA32_STACK_MAP_TUPLE_COUNT_OFFSET) };
			}
			const link = readLE16(bytes, entry + BLUA32_STACK_MAP_LINK_PLUS_ONE_OFFSET);
			const delta = readLE16(bytes, entry + BLUA32_STACK_MAP_LENT_DELTA_OFFSET) << 16 >> 16;
			return { roots, tuples, ...(link === BLUA32_STACK_MAP_TERMINAL_LINK ? { terminal: true } : link ? { linkLane: link - 1 } : {}), ...(delta ? { lentDelta: delta } : {}) };
		}
		if (pc < pcOffset) lo = middle + 1;
		else hi = middle;
	}
	return undefined;
}
