import { JSON_SCHEMA, load } from 'js-yaml';
import { compareAssetTokens, hashAssetId, type AssetToken } from './tokens';
import { quoteLuaString } from 'bmsx-sdk/toolchain/ts/lua/syntax/string_literal';
import { romAssetSymbolName } from './asset_symbols';
import type { RomAsset } from './assets';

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
 * reference can select a nested map field with #key.subkey; a reference to a
 * linked asset is its link value. Strings are text.
 */
export function emitRomDocuments(assets: readonly RomAsset[], linked: ReadonlyMap<string, string>, lines: string[]): void {
	const byId = new Map<string, RomAsset>();
	const groups = new Map<string, Array<AssetToken & { name: string }>>();
	const pending = new Set<RomAsset>();
	const emitted = new Set<RomAsset>();
	for (const asset of assets) if (asset.document !== undefined) byId.set(`${asset.type}:${asset.resid}`, asset);
	function reference(key: string, path: string): string {
		const [id, field] = key.split('#');
		const target = byId.get(id);
		if (!target) {
			const name = linked.get(id);
			if (name !== undefined && field === undefined) return 'assets.' + name;
			throw new Error(`${path}: unknown ROM resource '${id}'.`);
		}
		emit(target);
		let expr = 'assets.' + romAssetSymbolName(target.type, target.resid);
		if (field !== undefined) {
			let value = target.document!.value;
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
	function emit(asset: RomAsset): void {
		if (emitted.has(asset)) return;
		const document = asset.document!;
		if (pending.has(asset)) throw new Error(`${document.path}: circular ROM data reference.`);
		pending.add(asset);
		const value = literal(document.value, document.path);
		const name = romAssetSymbolName(asset.type, asset.resid);
		lines.push(`assets.${name} = ${value}`);
		pending.delete(asset);
		emitted.add(asset);
		// name.group.yaml contributes to the same ordered span on every relink.
		const group = /\.([^.\/]+)\.(?:ya?ml|json)$/i.exec(document.path)?.[1].toLowerCase();
		if (group) {
			let entries = groups.get(group);
			if (!entries) groups.set(group, entries = []);
			entries.push({ ...hashAssetId(asset.resid), name });
		}
	}
	for (const asset of byId.values()) emit(asset);
	lines.push('assets.groups = {');
	for (const [group, entries] of groups) {
		lines.push(`[${quoteLuaString(group)}] = { ${entries.sort(compareAssetTokens).map(e => 'assets.' + e.name).join(', ')} },`);
	}
	lines.push('}');
}
