export type RomBuildRecipe = {
	domain: 'system' | 'cart';
	debug: boolean;
	optLevel: 0 | 1 | 2 | 3;
	projectRoot: string;
	toolchain: string;
};
/** file is relative to the build's root, not necessarily a basename. */
export type RomBuildOutput = { file: string; digest: string };
// One target, one immutable result.
export type RomArtifact = {
	id: string; key: string; target: string; recipe: RomBuildRecipe; inputs: string;
	/** The ROM; its index and the files attached to the build lie in its companion folder. */
	rom: RomBuildOutput; index: RomBuildOutput; attachments: readonly RomBuildOutput[];
};

/** The folder beside a ROM that holds its build's index and attachments: its path with `.d` for `.rom`
 * (`pietious.rom` → `pietious.d/`, `pietious.debug.rom` → `pietious.debug.d/`). No other folder ends in
 * `.d`, so a companion never meets one, the BIOS's `system/` included. Builds and their exports share
 * this layout. */
// disable-next-line single_line_method_pattern -- the one statement of the layout rule every reader of a build uses.
export function romCompanion(rom: string): string {
	return `${rom.slice(0, -'.rom'.length)}.d`;
}

/** Every file a build publishes. */
export function romBuildFiles(artifact: RomArtifact): RomBuildOutput[] {
	return [artifact.rom, artifact.index, ...artifact.attachments];
}
