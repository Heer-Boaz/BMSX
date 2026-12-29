import { escapeUTF8 } from 'entities';

export const PLAYER_MANIFEST = 'manifest.webmanifest';
export const PLAYER_INPUT_TRACE_SCRIPT = 'input-trace.js';
export const PLAYER_SYSTEM_ROM = 'system/bmsx-bios.rom';
/** Only the player template contains this slot; packaging fills it from the cartridge title. */
export const PLAYER_TITLE_SLOT = '{{BMSX_TITLE}}';
export const PLAYER_CARTRIDGE_SLOT = '{{BMSX_CARTRIDGE}}';
/** The path from the page to the folder with the player and the BIOS. */
export const PLAYER_ROOT_SLOT = '{{BMSX_ROOT}}';

/** Titles and URLs occupy HTML text or quoted attributes, never executable JavaScript. */
export function renderPlayerPage(template: string, title: string, cartridgeUrl: string, root: string): string {
	const values: Readonly<Record<string, string>> = {
		[PLAYER_TITLE_SLOT]: title,
		[PLAYER_CARTRIDGE_SLOT]: cartridgeUrl,
		[PLAYER_ROOT_SLOT]: root,
	};
	return template.replace(/\{\{BMSX_(?:TITLE|CARTRIDGE|ROOT)\}\}/g, slot => escapeUTF8(values[slot]));
}

/** HTML title and manifest name come from the same cartridge title. */
export function renderPlayerManifest(manifest: string, title: string): string {
	return JSON.stringify({ ...JSON.parse(manifest), name: title, short_name: title }, null, '\t');
}
