import { readFileSync, writeFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { romAssetSymbolName } from '../../../../toolchain/ts/rompack/asset_symbols';

const SEAL_DISSOLVE_COUNT = 7;
const DOOR_HEIGHT = 3;
const doorTypes = new Set(['draaideur_blauw', 'draaideur_rood']);

type RoomObject = { type: string; x: number; y: number };
type RoomSource = {
	subtype: string;
	map: string[];
	objects?: RoomObject[];
	stairs_open_rows?: Record<string, string>;
};

type BaseTerrain = { tape: number; dissolve?: number[] };
type RoomTerrain = { base: BaseTerrain; stairs_open?: BaseTerrain; seal_cleared?: BaseTerrain };

const checkerTheme = (colour: string) => ({
	kind: 'checker' as const,
	front: `castle_front_${colour}_1`,
	tile: `castle_tile_${colour}_`,
});
const gardenTheme = (colour: string) => ({
	kind: 'grid' as const,
	front: 'castle_front_blue_1',
	tile: `castle_tile_${colour}_`,
});
const background = new Map<string, { kind: 'checker' | 'grid' | 'world'; front: string; tile: string }>([
	['castleblue', checkerTheme('blue')],
	['castlegold', checkerTheme('gold')],
	['castlegarden', gardenTheme('garden')],
	['castlered', gardenTheme('red')],
	['castlestone', gardenTheme('stone')],
	['world', { kind: 'world' as const, front: 'frontworld_l', tile: 'backworld_' }],
]);
const pillar = new Map([
	['castleblue', 'castle_pillar_blue_'],
	['castlegarden', 'castle_pillar_garden_'],
	['castlegold', 'castle_pillar_red_'],
	['castlered', 'castle_pillar_red_'],
	['castlestone', 'castle_pillar_stone_'],
	['world', 'backworld_pillar_'],
]);
const worldBackground = ['ul', 'ur', 'dl', 'dr', 'ur', 'ul', 'dr', 'dl'];

function screenRows(room: RoomSource): string[] {
	const rows = room.map.slice();
	for (const object of room.objects ?? []) {
		if (!doorTypes.has(object.type)) continue;
		for (let y = object.y; y < object.y + DOOR_HEIGHT; ++y) {
			const row = rows[y];
			rows[y] = row.slice(0, object.x) + '.' + row.slice(object.x + 1);
		}
	}
	return rows;
}

function tileArtAt(rows: readonly string[], subtype: string, x: number, y: number, phase: number): string | undefined {
	const theme = background.get(subtype)!;
	const ch = rows[y][x];
	switch (ch) {
		case '#': return theme.front;
		case '$':
			// Authored walls disappear along staggered diagonal bands.
			return theme.kind === 'world' && phase - 1 >= (x + 1 + (y + 1) * 3) % 6 + 1 ? undefined : theme.front;
		case '-': case '_': return 'castle_stairs_l';
		case '=': case '+': return 'castle_stairs_r';
		case 'p': return pillar.get(subtype)! + 'l1';
		case 'i': return pillar.get(subtype)! + 'r1';
		case 'a': return pillar.get(subtype)! + 'l3';
		case 'r': return pillar.get(subtype)! + 'r3';
		case 'l': {
			if (y > 0 && y + 1 < rows.length) {
				const above = rows[y - 1][x], below = rows[y + 1][x];
				if (above === 'p' && below === 'a') return pillar.get(subtype)! + 'l2';
				if (above === 'i' && below === 'r') return pillar.get(subtype)! + 'r2';
			}
			break;
		}
	}
	const above = y === 0 ? '.' : rows[y - 1][x];
	const dark = above === '#' || above === '$';
	switch (theme.kind) {
		case 'checker':
			return theme.tile + (((x ^ y) & 1) === 0 ? 'l' : 'r') + (dark ? '_dark' : '');
		case 'grid':
			return theme.tile + (dark ? `dark_${(x & 3) + 1}` : `${(x & 3) + 1}_${(y & 3) + 1}`);
		case 'world': {
			const quadrant = worldBackground[(y & 3) * 2 + (x & 1)];
			if (phase === 0) return theme.tile + quadrant + (dark ? '_dark' : '');
			if (phase < SEAL_DISSOLVE_COUNT) return theme.tile + quadrant + '_dissolve_' + (phase - 1);
			return undefined;
		}
	}
}

/** Compile the captured authored map. The runtime reads one aligned word per
 * row and then its implicit-position u8 spans; only the atlas art projection
 * depends on where the GPU admitted the texture. */
function compileTerrain(rooms: Record<string, RoomSource>) {
	const layouts: Record<string, RoomTerrain> = {};
	const ordinals = new Map<string, number>();
	const chunks: Buffer[] = [];
	let size = 0;
	let bodyCapacity = 0;
	const append = (bytes: Buffer) => {
		const offset = size;
		size += bytes.length;
		chunks.push(bytes);
		return offset;
	};
	const appendWords = (bytes: Buffer) => {
		append(Buffer.alloc((-size) & 3));
		return append(bytes);
	};
	const artOrdinal = (id: string) => {
		let ordinal = ordinals.get(id);
		if (ordinal === undefined) {
			ordinal = ordinals.size + 1;
			if (ordinal > 255) throw new Error('Pietious terrain art exceeds 255 tile ordinals.');
			ordinals.set(id, ordinal);
		}
		return ordinal;
	};
	const packRows = (rows: string[], subtype: string, phase: number) => {
		const directory = Buffer.alloc(rows.length * 4);
		const start = appendWords(directory);
		let bodyWords = 0;
		let previousOrdinal = 0;
		for (let y = 0; y < rows.length; ++y) {
			const bytes = [0];
			let span = 0;
			for (let x = 0; x < rows[y].length; ++x) {
				const art = tileArtAt(rows, subtype, x, y, phase);
				if (art === undefined) {
					span = 0;
				} else {
					if (span === 0) {
						span = bytes.length + 1;
						bytes.push(x, 0);
					}
					++bytes[span];
					const ordinal = artOrdinal(art);
					bytes.push(ordinal);
					// Different art can require a new draw-mode word after any
					// atlas placement; repeated ordinals cannot change mode.
					bodyWords += ordinal === previousOrdinal ? 3 : 4;
					previousOrdinal = ordinal;
				}
			}
			bytes[0] = bytes.length;
			directory.writeUInt32LE(append(Buffer.from(bytes)), y * 4);
		}
		bodyCapacity = Math.max(bodyCapacity, bodyWords);
		return start;
	};
	const layout = (rows: string[], subtype: string, seal: boolean): BaseTerrain => {
		const tape = packRows(rows, subtype, 0);
		if (!seal) return { tape };
		const dissolve = [];
		for (let phase = 1; phase <= SEAL_DISSOLVE_COUNT; ++phase) dissolve.push(packRows(rows, subtype, phase));
		return { tape, dissolve };
	};

	for (const [id, room] of Object.entries(rooms)) {
		const rows = screenRows(room);
		const seal = room.objects?.some(object => object.type === 'seal') === true;
		const terrain: RoomTerrain = { base: layout(rows, room.subtype, seal) };
		layouts[id] = terrain;
		if (room.stairs_open_rows !== undefined) {
			const opened = rows.slice();
			for (const [ordinal, row] of Object.entries(room.stairs_open_rows)) opened[Number(ordinal) - 1] = row;
			terrain.stairs_open = layout(opened, room.subtype, false);
		}
		if (seal) {
			terrain.seal_cleared = layout(rows.map(row => row.replaceAll('$', '.')), room.subtype, true);
		}
	}
	const lines = [
		'-- Generated by carts/pietious/dev/tools/terrain.ts from castle_map.yaml.',
		'module<const>',
		"local assets<const> = require('bmsx/assets')",
		'rodata art: word[] = {',
	];
	for (const id of ordinals.keys()) lines.push(`\tassets.${romAssetSymbolName('image', id)}_addr,`);
	lines.push('}', `return { body_words = ${bodyCapacity}, art = art, rooms = {`);
	for (const [id, variants] of Object.entries(layouts)) {
		lines.push(`\t[${id}] = {`);
		for (const [name, variant] of Object.entries(variants)) {
			const phases = variant.dissolve ? `, dissolve = { ${variant.dissolve.join(', ')} }` : '';
			lines.push(`\t\t${name} = { tape = ${variant.tape}${phases} },`);
		}
		lines.push('\t},');
	}
	lines.push('} }', '');
	return { tape: Buffer.concat(chunks, size), module: lines.join('\n') };
}

const root = 'carts/pietious';
const rooms = load(readFileSync(root + '/res/data/castle_map.yaml', 'utf8')) as Record<string, RoomSource>;
const result = compileTerrain(rooms);
const tapePath = root + '/res/data/pietious_terrain_tape.bin';
const modulePath = root + '/room/terrain_layout.lua';
if (process.argv.includes('--check')) {
	if (!result.tape.equals(readFileSync(tapePath)) || result.module !== readFileSync(modulePath, 'utf8')) {
		throw new Error('Regenerate Pietious terrain with tsx carts/pietious/dev/tools/terrain.ts');
	}
} else {
	writeFileSync(tapePath, result.tape);
	writeFileSync(modulePath, result.module);
}
