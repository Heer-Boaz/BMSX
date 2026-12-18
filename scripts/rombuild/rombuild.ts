import { readFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { load as parseYaml } from 'js-yaml';
import { parseCartManifest } from '../../machine/ts/rompack/manifest';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { toLuaModulePath } from '../../toolchain/ts/lua/module_path';
import { readBlua32BiosImports } from '../../toolchain/ts/rompack/blua32_bios_imports';
import { parseBlua32SourceModules, type LuaSourceFile } from '../../toolchain/ts/rompack/blua32_image_builder';
import { decodeBinary } from '../../machine/ts/common/serializer/binencoder';
import type { ProgramDataObject } from '../../toolchain/ts/lua/compiler/program_object';
import { builtinLuaModules, encodeRom, linkRomImage, type RomImagePart } from '../../toolchain/ts/rompack/rom_build';
import { layoutRomPrefix } from '../../toolchain/ts/rompack/rom_prefix_layout';
import { BIOS_PUBLIC_MODULES, BIOS_STRING_INDEX_MODULE } from '../../toolchain/ts/rompack/system';
import { publishFileBytes } from '../lib/file_publish';
import { reportLuaCompileErrors } from '../lib/lua_diagnostics';

const USAGE = `Usage: build:rom -- -o <rom> (--system | --manifest <rommanifest> --system-rom <bios rom>) [--root <dir>] [--debug] [-O0..-O3] <file>...
  Each .lua file is a Lua source of the program; every other file is a data object.
  A source's module path is its path relative to --root (default: the current directory),
  or relative to the current directory if it lies outside the root.
  --system      Build the BIOS.
  --debug       Include the program's diagnostics (sources, symbols, layout) in the ROM.
`;

async function main(): Promise<void> {
	const args = process.argv.slice(2).map(arg => /^-O[0-3]$/.test(arg) ? `--opt=${arg[2]}` : arg);
	const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
		output: { type: 'string', short: 'o' }, manifest: { type: 'string' }, 'system-rom': { type: 'string' },
		system: { type: 'boolean', default: false }, root: { type: 'string', default: '.' },
		debug: { type: 'boolean', default: false }, opt: { type: 'string', default: '3' }, help: { type: 'boolean', short: 'h' },
	} });
	if (values.help) { process.stdout.write(USAGE); return; }
	if (values.output === undefined) throw new Error(`Expected -o <rom>.\n${USAGE}`);
	if (!['0', '1', '2', '3'].includes(values.opt)) throw new Error('Expected optimizer level 0..3');
	if (values.system === (values.manifest !== undefined)) throw new Error(`Expected either --system or --manifest.\n${USAGE}`);
	if (!values.system && values['system-rom'] === undefined) throw new Error('A cartridge links against a BIOS: expected --system-rom <bios rom>.');
	const root = resolve(values.root);
	const sources: LuaSourceFile[] = [];
	const dataObjects: ProgramDataObject[] = [];
	for (const file of positionals) {
		const path = resolve(file);
		if (path.toLowerCase().endsWith('.lua')) {
			const fromRoot = relative(root, path);
			const displayPath = (fromRoot.startsWith('..') ? relative(process.cwd(), path) : fromRoot).split(sep).join('/');
			sources.push({ path: toLuaModulePath(displayPath), displayPath, source: await readFile(path, 'utf8') });
		} else {
			dataObjects.push(decodeBinary(await readFile(path)) as ProgramDataObject);
		}
	}
	const optLevel = Number(values.opt) as 0 | 1 | 2 | 3;
	const domain = values.system ? 'system' : 'cart';
	const generatedLuaModules = builtinLuaModules(domain);
	const allSources = [...sources, ...generatedLuaModules.map(module => ({ path: module.path, displayPath: module.path, source: module.source }))];
	const common = { generatedLuaModules, dataObjects, optLevel, ramByteCount: PSX_MACHINE_SPEC.ramBytes };
	const prefix = values.manifest === undefined ? undefined
		: layoutRomPrefix(parseCartManifest(parseYaml(await readFile(values.manifest, 'utf8')), `ROM manifest "${values.manifest}"`));
	const biosImports = values['system-rom'] === undefined ? undefined : readBlua32BiosImports(await readFile(values['system-rom']));
	let part: RomImagePart | null = null;
	// A cart with nothing to link has no image.
	if (prefix === undefined || sources.length !== 0 || dataObjects.length !== 0) {
		const { linked, boot, diagnosticSources } = reportLuaCompileErrors(() => linkRomImage(parseBlua32SourceModules(sources), prefix === undefined
			? { ...common, domain: 'system', publicModules: BIOS_PUBLIC_MODULES, stringIndexModule: BIOS_STRING_INDEX_MODULE }
			: { ...common, domain: 'cart', prefix, biosImports: biosImports! }), allSources);
		part = {
			image: linked.bytes,
			boot,
			diagnostics: values.debug && diagnosticSources !== null ? { image: linked.layout, symbols: linked.symbols, sources: diagnosticSources } : null,
		};
	}
	const { bytes } = encodeRom(prefix, part);
	await publishFileBytes(resolve(values.output), Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
}

main().catch(error => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
