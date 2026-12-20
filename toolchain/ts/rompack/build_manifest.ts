export type RomBuildRecipe = {
	domain: 'system' | 'cart';
	debug: boolean;
	optLevel: 0 | 1 | 2 | 3;
	projectRoot: string;
};

/** The file of a ROM: its name, and `.debug` for a debug build. */
// disable-next-line single_line_method_pattern -- the one statement of the naming rule the build and its CLI share.
export function romFileName(name: string, debug: boolean): string {
	return `${name}${debug ? '.debug' : ''}.rom`;
}

/** The folder beside a ROM that holds its build's index and attachments: its path with `.d` for `.rom`
 * (`pietious.rom` → `pietious.d/`, `pietious.debug.rom` → `pietious.debug.d/`). No other folder ends in
 * `.d`, so a companion never meets one, the BIOS's `system/` included. Builds and their exports share
 * this layout. */
// disable-next-line single_line_method_pattern -- the one statement of the layout rule every reader of a build uses.
export function romCompanion(rom: string): string {
	return `${rom.slice(0, -'.rom'.length)}.d`;
}
