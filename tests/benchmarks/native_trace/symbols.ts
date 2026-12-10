/** Obtain source names for the actual measured bytes, including stripped release ROMs. */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { prepareMediaBuild } from '../../../scripts/rompacker/build';
import { RomArtifactStore } from '../../../scripts/rompacker/artifacts';
import { parseCartridgePackage, parseSystemRomImage } from '../../../machine/ts/rompack/image';
import { loadBlua32ToolingImage, type Blua32ToolingImage } from '../../../toolchain/ts/rompack/blua32_media';
import { blua32ImageBase } from '../../../toolchain/ts/rompack/blua32_image';
import { INSTRUCTION_BYTES } from '../../../machine/ts/spec/blua32/instruction_format';
import { CART_ROM_BASE, SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';

function sourceMap(image: Blua32ToolingImage) {
	const {metadata} = image.symbols!;
	const functions = image.layout.functions.map((f,i) => [f.codeAddress, f.codeByteCount, metadata.functionIds[i]]);
	const lines: [number,string,number][] = [];
	let path: string | undefined, line = 0;
	for (let i=0; i<metadata.debugRanges.length; ++i) {
		const r = metadata.debugRanges[i], p = r?.path ?? '', n = r?.start.line ?? 0;
		if (p !== path || n !== line) {
			lines.push([image.layout.header.textAddress + i * INSTRUCTION_BYTES, p, n]);
			path = p; line = n;
		}
	}
	return {functions, lines};
}

async function main() {
	const [game, biosPath, cartPath, output, opt] = process.argv.slice(2);
	const bytes = await Promise.all([readFile(biosPath), readFile(cartPath)]);
	const roms = [parseSystemRomImage(bytes[0]), parseCartridgePackage(bytes[1])];
	const system = loadBlua32ToolingImage(roms[0], SYSTEM_ROM_BASE)!;
	const images = [system, loadBlua32ToolingImage(roms[1], CART_ROM_BASE, undefined, blua32ImageBase(system.layout))!];
	const maps = images.map(image => image.symbols ? sourceMap(image) : null);
	const sha = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
	if (maps.includes(null)) {
		const stage = await mkdtemp(join(tmpdir(), 'bmsx-trace-symbols-'));
		try {
			await mkdir(join(stage,'system'));
			await prepareMediaBuild({domain:'cart', target:game, debug:false, optLevel:Number(opt) as 0|1|2|3,
				force:true, inputAccess:{kind:'filesystem'}}, new RomArtifactStore(join(stage,'store')), stage, () => {}, linked => {
				const i = linked.domain === 'system' ? 0 : 1;
				if (maps[i] !== null) return;
				// Verify the full linked image, not just function counts/addresses.
				const offset = linked.symbols.imageAddress - (i === 0 ? SYSTEM_ROM_BASE : CART_ROM_BASE);
				const original = roms[i].bytes.subarray(offset, offset + linked.bytes.byteLength);
				if (sha(original) !== sha(linked.bytes)) throw new Error(`${linked.domain} program differs from measured ROM: refusing to attach source locations`);
				maps[i] = sourceMap(linked);
			});
		} finally { await rm(stage, {recursive:true, force:true}); }
	}
	await writeFile(output, JSON.stringify({sha256:bytes.map(sha), images:maps}));
}
main().catch(e => { console.error(e); process.exitCode = 1; });
