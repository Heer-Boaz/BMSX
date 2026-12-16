import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCartHeader } from '../../machine/ts/rompack/format';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { loadBlua32ToolingImage } from '../../toolchain/ts/rompack/blua32_media';
import { linkRawTestBlua32Pair, writeAD } from '../helpers/blua32';
import { createTestRuntimeRomPayload } from '../helpers/runtime_sources';

import { Bc } from '../../machine/ts/spec/blua32/bytecode';
const text = new Uint8Array(INSTRUCTION_BYTES);
writeAD(text, 0, Bc.RET0, 0, 1);
const source = { text, functions: [{ firstWord: 0, wordCount: 1 }], functionIds: ['entry'] };
const pair = linkRawTestBlua32Pair(source, source);

for (const [domain, bytes, base] of [
	['system', pair.systemRomBytes, SYSTEM_ROM_BASE],
	['cart', pair.cartRomBytes, CART_ROM_BASE],
] as const) {
	const rom = { bytes, header: parseCartHeader(bytes) };
	test(`${domain} symbols come from the build, never the physical image`, () => {
		const symbols = domain === 'system' ? pair.systemSymbols : pair.cartSymbols;
		const bare = loadBlua32ToolingImage(rom, base, undefined)!;
		const studio = loadBlua32ToolingImage(rom, base, symbols)!;
		assert.equal(bare.symbols, null);
		assert.equal(studio.symbols, symbols);
		assert.deepEqual(studio.layout.textBytes, text);
		assert.deepEqual(studio.layout, bare.layout);
	});
}

test('data-only media have no executable image', () => {
	const bytes = createTestRuntimeRomPayload();
	const rom = { bytes, header: parseCartHeader(bytes) };
	assert.equal(loadBlua32ToolingImage(rom, CART_ROM_BASE, undefined), null);
});
