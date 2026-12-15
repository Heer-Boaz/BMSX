import { JSON_SCHEMA, load } from 'js-yaml';
import { compareAssetTokens, hashAssetId, type AssetToken } from './tokens';
import { quoteLuaString } from '../lua/syntax/string_literal';
import type { RomAssetSymbol } from './asset_symbols';

type Datum = null | boolean | number | string | Datum[] | { [key: string]: Datum };
export type RomDocument = { path: string; value: Datum };

export function parseRomDocument(path: string, text: string): RomDocument {
	const value = path.toLowerCase().endsWith('.json') ? JSON.parse(text) : load(text, { schema: JSON_SCHEMA, filename: path });
	return { path, value };
}

/**
 * Static data uses the ordinary module<const> value graph, not a second
 * serialization inside the image. Only escaping tables become ROM records.
 * A singleton {$asset: "kind:id"} names a resource in this image. A data
 * reference can select a nested map field with #key.subkey. Strings are text.
 */
export function emitRomDocuments(symbols: readonly RomAssetSymbol[], lines: string[]): void {
	const byId = new Map<string, RomAssetSymbol>();
	const groups = new Map<string, Array<AssetToken & { name: string }>>();
	const pending = new Set<RomAssetSymbol>();
	const emitted = new Set<RomAssetSymbol>();
	for (const symbol of symbols) byId.set(`${symbol.assetType}:${symbol.assetId}`, symbol);
	// The catalog binds audio identities. Only the selected player reads the
	// format-specific payload; the two payloads share no layout assumptions.
	lines.push('struct rom_audio', 'priority: word', 'sample: word', 'score: word', 'end',
		'struct rom_sample', 'addr: word', 'bytes: word',
		'frames: word', 'hz: word', 'channels: word', 'plane_bytes: word', 'badp: word',
		'loop_start: word', 'loop_end: word', 'loop_left: word', 'loop_right: word', 'end',
		'struct rom_score', 'notes: word', 'count: word', 'fade_count: word',
		'waves: word', 'instruments: word', 'hz: word', 'release: word',
		'period: word', 'numerator: word', 'denominator: word', 'end',
		'struct rom_span', 'addr: word', 'bytes: word', 'end');
	for (const symbol of symbols) {
		const { name, audio, score } = symbol;
		if (score) {
			const [period, numerator, denominator] = score.loop ?? [0, 0, 1];
			const waves = byId.get('bin:' + score.waves)!;
			const instruments = byId.get('bin:' + score.instruments)!;
			lines.push(`rodata score_${name}: rom_score = {`,
				`notes = assets.${name}_addr, count = ${score.notes}, fade_count = ${score.fade},`,
				`waves = assets.${waves.name}_addr, instruments = assets.${instruments.name}_addr,`,
				`hz = ${score.hz}, release = ${score.release}, period = ${period}, numerator = ${numerator}, denominator = ${denominator} }`,
				`rodata ref_${name}: rom_audio = { priority = ${score.priority}, sample = 0, score = score_${name} }`);
		} else if (audio) {
			lines.push(`rodata sample_${name}: rom_sample = {`,
				`addr = assets.${name}_addr, bytes = assets.${name}_len,`,
				`frames = ${audio.frames}, hz = ${audio.sampleRate}, channels = ${audio.channels}, plane_bytes = ${audio.planeBytes}, badp = ${audio.format === 'badp' ? 1 : 0},`,
				`loop_start = ${audio.loopStartFrame}, loop_end = ${audio.loopEndFrame}, loop_left = ${audio.loopLeft}, loop_right = ${audio.loopRight} }`,
				`rodata ref_${name}: rom_audio = { priority = ${audio.priority}, sample = sample_${name}, score = 0 }`);
		} else continue;
		lines.push(`assets.${name} = ref_${name}`);
		emitted.add(symbol);
	}
	function reference(key: string, path: string): string {
		const [id, field] = key.split('#');
		const target = byId.get(id);
		if (!target) throw new Error(`${path}: unknown ROM resource '${id}'.`);
		if (target.document) {
			emit(target);
			let expr = 'assets.' + target.name;
			if (field !== undefined) {
				let value = target.document.value;
				for (const name of field.split('.')) {
					if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(value, name)) {
						throw new Error(`${path}: unknown ROM data field '${key}'.`);
					}
					value = value[name];
					expr += '[' + quoteLuaString(name) + ']';
				}
			}
			return expr;
		}
		if (field !== undefined) throw new Error(`${path}: '${id}' is not structured data.`);
		if (target.image) return target.imageName!;
		if (target.texture) return 'desc_' + target.name;
		const name = target.name;
		// Storage initializers, unlike scalar copies of provisional addresses,
		// reference the final link expressions even when the tail moves.
		if (!emitted.has(target)) {
			emitted.add(target);
			lines.push(`rodata ref_${name}: rom_span = { addr = assets.${name}_addr, bytes = assets.${name}_len }`);
		}
		return 'ref_' + name;
	}
	function literal(value: Datum, path: string): string {
		if (value === null) return 'nil';
		if (typeof value === 'string') return quoteLuaString(value);
		if (typeof value !== 'object') return String(value);
		if (Array.isArray(value)) return '{' + value.map(item => literal(item, path)).join(',') + '}';
		if (Object.hasOwn(value, '$asset')) {
			if (typeof value.$asset !== 'string' || Object.keys(value).length !== 1) throw new Error(`${path}: expected a single $asset reference.`);
			return reference(value.$asset, path);
		}
		return '{' + Object.keys(value).map(k => '[' + quoteLuaString(k) + ']=' + literal(value[k], path)).join(',') + '}';
	}
	function emit(symbol: RomAssetSymbol): void {
		if (emitted.has(symbol)) return;
		const document = symbol.document!;
		if (pending.has(symbol)) throw new Error(`${document.path}: circular ROM data reference.`);
		pending.add(symbol);
		const value = literal(document.value, document.path);
		lines.push(`assets.${symbol.name} = ${value}`);
		pending.delete(symbol);
		emitted.add(symbol);
		// name.group.yaml contributes to the same ordered span on every relink.
		const group = /\.([^.\/]+)\.(?:ya?ml|json)$/i.exec(document.path)?.[1].toLowerCase();
		if (group) {
			let entries = groups.get(group);
			if (!entries) groups.set(group, entries = []);
			entries.push({ ...hashAssetId(symbol.assetId), name: symbol.name });
		}
	}
	for (const symbol of symbols) if (symbol.document) emit(symbol);
	lines.push('assets.groups = {');
	for (const [group, entries] of groups) {
		lines.push(`[${quoteLuaString(group)}] = { ${entries.sort(compareAssetTokens).map(e => 'assets.' + e.name).join(', ')} },`);
	}
	lines.push('}');
}
