import type { CartridgeIndex, PackedCartridgeIndex, RomAsset } from '../../../cartlib/tools/assets';
import type { RomImageDomain } from '../../../machine/ts/rompack/image';
import type { AssetId, AssetType } from '../../../cartlib/tools/asset_entry';

export type RomSourceLayer<TDomain extends RomImageDomain = RomImageDomain> = {
	id: TDomain;
	index: CartridgeIndex;
	bytes: Uint8Array;
};

export type PackedRomSourceLayer<TDomain extends RomImageDomain = RomImageDomain> = Omit<RomSourceLayer<TDomain>, 'index'> & {
	index: PackedCartridgeIndex;
};

export interface RawRomSource {
	getEntry(type: AssetType, id: AssetId): RomAsset | null;
	getEntryByPath(path: string): RomAsset | null;
	getBytes(entry: RomAsset): Uint8Array;
	getBytesView(entry: RomAsset): Uint8Array;
	list(type?: AssetType): RomAsset[];
}

export class RomSourceStack implements RawRomSource {
	private readonly byType = new Map<AssetType, Map<AssetId, RomAsset>>();
	private readonly paths = new Map<string, RomAsset>();
	private readonly bytesByDomain: Partial<Record<RomImageDomain, Uint8Array>> = {};

	public constructor(private readonly layers: RomSourceLayer[]) {
		// Layer precedence and tombstones apply to (kind, id), just like
		// $asset references. A texture cannot hide a score of the same name.
		for (const layer of layers) {
			this.bytesByDomain[layer.id] = layer.bytes;
			for (const entry of layer.index.entries) {
				let entries = this.byType.get(entry.type);
				if (!entries) this.byType.set(entry.type, entries = new Map());
				if (!entries.has(entry.resid)) entries.set(entry.resid, entry);
				if (entry.source_path && !this.paths.has(entry.source_path)) this.paths.set(entry.source_path, entry);
			}
		}
	}

	public getEntry(type: AssetType, id: AssetId): RomAsset | null {
		const entry = this.byType.get(type)?.get(id);
		return entry && entry.op !== 'delete' ? entry : null;
	}

	public getEntryByPath(path: string): RomAsset | null {
		const entry = this.paths.get(path);
		return entry && entry.op !== 'delete' ? entry : null;
	}

	public list(type?: AssetType): RomAsset[] {
		// Document and source order matters across asset types.
		const out: RomAsset[] = [];
		for (const layer of this.layers) {
			for (const entry of layer.index.entries) {
				if ((!type || entry.type === type) && this.getEntry(entry.type, entry.resid) === entry) out.push(entry);
			}
		}
		return out;
	}

	public getBytes(entry: RomAsset): Uint8Array {
		return this.getBytesView(entry).slice();
	}

	public getBytesView(entry: RomAsset): Uint8Array {
		if (entry.type === 'lua') return entry.buffer!;
		const bytes = this.bytesByDomain[entry.payload_id];
		return bytes.subarray(entry.start, entry.end);
	}
}
