import { readFileSync } from 'node:fs';

/** Numeric parser and decimal conversion linked by the production base library. */
export const BASE_FIRMWARE_MODULES = ['base', 'debug/lines', 'debug/scopes', 'number/parse'].map(path => ({
	path, source: readFileSync(`machine/bios/${path}.lua`, 'utf8'),
}));

/** Production library plus its firmware-owned lifetime dependency. */
export const COROUTINE_FIRMWARE_MODULES = ['debug/frame_scopes', 'coroutine'].map(path => ({
	path, source: readFileSync(`machine/bios/${path}.lua`, 'utf8'),
}));

/** The public string library and its modules (base and table are boot dependencies). */
export const STRING_FIRMWARE_PATHS = ['string', 'string/base', 'string/pattern', 'string/pattern_match', 'string/format',
	'number/format', 'string/pack', 'string/float/decode', 'string/float/encode'] as const;
