export type AssetType = 'image' | 'texture' | 'audio' | 'data' | 'bin' | 'collision_shape' | 'model' | 'lua' | 'code';
export type AssetId = string;
export type RomAssetOp = 'delete';

export type AssetEntry = {
	resid: AssetId;
	type: AssetType;
	id_token_lo: number;
	id_token_hi: number;
	op?: RomAssetOp;
	start?: number;
	end?: number;
	/** Lua source participates in the ordinary program, rather than source-only tooling. */
	program_module: boolean;
	model_texture_start?: number;
	model_texture_end?: number;
	collision_bin_start?: number;
	collision_bin_end?: number;
	source_path?: string;
	normalized_source_path?: string;
	update_timestamp?: number;
};
