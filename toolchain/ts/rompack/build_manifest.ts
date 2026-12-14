export type RomBuildRecipe = {
	domain: 'system' | 'cart';
	debug: boolean;
	optLevel: 0 | 1 | 2 | 3;
	projectRoot: string;
	toolchain: string;
};
/** file is relative to the receipt's output root, not necessarily a basename. */
export type RomBuildOutput = { file: string; digest: string };
// One target, one immutable result. A cartridge references the system it linked against.
export type RomArtifact = {
	id: string; key: string; target: string; recipe: RomBuildRecipe; inputs: string;
	outputs: readonly RomBuildOutput[];
	systemId?: string;
};
