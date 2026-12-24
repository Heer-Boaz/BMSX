#!/usr/bin/env tsx
import { existsSync, readdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { spawnSync } from 'cross-spawn';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { createCliUi } from '../lib/cli_ui';
import { BIOS_OBJECT_DIRECTORY, captureBios } from './bios_build';
import { captureCart } from './build';
import { resolveCartDependencies, type DependencyBuild } from './lua_inputs';
import { publishRomBuild } from './publish';

/** Where the build of a cart's dependency writes, in a folder of its name: a disposable cache. */
const DEPENDENCY_OUTPUT = '.bmsx/build';
/** Where a cart keeps the artwork published with its builds: covers and icons for the hosts' menus. */
const ARTWORK_DIRECTORY = 'artwork';

const ui = createCliUi({ bannerTitle: 'BMSX ROM PACKER', labelWidth: 14 });

/** `<name>=<folder>`, as --override takes it. */
function parseOverride(text: string): [name: string, folder: string] {
	const separator = text.indexOf('=');
	if (separator < 1 || separator === text.length - 1) throw new Error(`Expected --override <dependency>=<folder>, not "${text}".`);
	return [text.slice(0, separator), text.slice(separator + 1)];
}

/** Run the build a dependency brings: a step of the cart's build, which reports what stops it itself.
 * cross-spawn starts a script by its shebang on Windows too, which Node's own spawn does not. */
function runDependencyBuild({ name, program }: DependencyBuild, args: readonly string[]): void {
	const result = spawnSync(program, args, { stdio: 'inherit' });
	if (result.error) throw result.error;
	if (result.status !== 0) throw new Error(`The cart's build stopped in the step that ${name} brings.`);
}

type BuildOptions = { projectRoot: string; optLevel: 0 | 1 | 2 | 3; verbose: boolean; force: boolean; outputDirectory: string };

/** Build a cart: resolve its dependencies once, run the build one brings, then link the cart with what
 * that made and the Lua of the same packages. */
async function buildCart(options: BuildOptions, manifest: string, overrides: ReadonlyMap<string, string>, systemRom?: string): Promise<void> {
	const { projectRoot, optLevel, verbose, force } = options;
	const { libraries, build } = resolveCartDependencies(projectRoot, overrides);
	for (const [name, folder] of overrides) ui.bullet('Override', `${name} from ${resolve(folder)}, not the installed package`);

	const attachments: string[] = [];
	let linkRoot: string | undefined;
	if (build !== undefined) {
		const output = join(projectRoot, DEPENDENCY_OUTPUT, build.name);
		if (force) await rm(output, { recursive: true, force: true });
		runDependencyBuild(build, [projectRoot, output, ...verbose ? ['--verbose'] : []]);
		linkRoot = join(output, 'link');
		for (const file of readdirSync(join(output, 'attach'))) attachments.push(join(output, 'attach', file));
	}
	const artwork = join(projectRoot, ARTWORK_DIRECTORY);
	if (existsSync(artwork)) attachments.push(artwork);
	await publishRomBuild(ui, options, progress => captureCart({ projectRoot, manifest, libraries, linkRoot, attachments,
		systemRom, optLevel, inputAccess: { kind: 'filesystem' } }, progress));
}

async function main(): Promise<void> {
	// Preserve the repository's -O convention at the CLI boundary.
	const args = process.argv.slice(2).map(arg => /^-O[0-3]$/.test(arg) ? `--opt=${arg[2]}` : arg);
	const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
		override: { type: 'string', multiple: true, default: [] },
		opt: { type: 'string', default: '3' }, force: { type: 'boolean', default: false },
		verbose: { type: 'boolean', short: 'v', default: false },
		'output-dir': { type: 'string', default: process.env.ROM_OUTPUT_DIR ?? './dist' },
		'system-rom': { type: 'string' },
		help: { type: 'boolean', short: 'h' },
	} });
	if (values.help) {
		ui.writeOut('Usage: bmsx-build [<project>] [--override <dependency>=<folder>]... [-O0..-O3] [--force]\n'
			+ 'Builds the ROM of the project <project> (default: the current folder). A cart is its Lua, its ROM manifest\n'
			+ 'res/manifest/manifest.rommanifest, whose shortname names the cart, and the dependencies in its package.json.\n'
			+ `A project without a ROM manifest is a BIOS: its Lua and the objects in its ${BIOS_OBJECT_DIRECTORY} folder, built as\n`
			+ `<output-dir>/system/${SYSTEM_ROM_NAME}.rom.\n`
			+ '  --override <dependency>=<folder>\n'
			+ '                      Take this dependency from <folder> instead of its installed package, for this build\n'
			+ '  --output-dir <dir>  Write the build and the BIOS it links against here (default: dist)\n'
			+ '  --system-rom <rom>  Link against the BIOS build exported at <rom> (default: the toolchain\'s BIOS)\n'
			+ '  --force             Build everything again, even when nothing changed since the last build\n'
			+ '  -v, --verbose       Print build details\n'
			+ 'The cartridge is written as <output-dir>/<cart>.rom with its index, its attachments and the project\'s\n'
			+ `${ARTWORK_DIRECTORY} folder in the companion folder <output-dir>/<cart>.d/, which the build replaces whole; its BIOS\n`
			+ 'under <output-dir>/system/. A build whose inputs are those of the last one, with every output in place, does nothing.\n');
		return;
	}
	if (!['0', '1', '2', '3'].includes(values.opt)) throw new Error('Expected optimizer level 0..3');
	if (positionals.length > 1) throw new Error(`Expected one project, not ${positionals.join(' ')}`);
	// Project paths are working-directory relative, as the ROM's index records them.
	const projectRoot = relative(process.cwd(), resolve(positionals[0] ?? '.')) || '.';
	const options: BuildOptions = { projectRoot, optLevel: Number(values.opt) as 0 | 1 | 2 | 3,
		verbose: values.verbose, force: values.force, outputDirectory: values['output-dir'] };
	const manifest = join(projectRoot, 'res', 'manifest', 'manifest.rommanifest');
	const bios = !existsSync(manifest);
	if (bios && !existsSync(join(projectRoot, BIOS_OBJECT_DIRECTORY))) {
		throw new Error(`${resolve(projectRoot)} is no cart, which has a ${relative(projectRoot, manifest)}, and no BIOS, which has an ${BIOS_OBJECT_DIRECTORY} folder.`);
	}
	if (bios && (values.override.length !== 0 || values['system-rom'] !== undefined)) throw new Error('--override and --system-rom are for a cart, not a BIOS.');
	ui.printBanner(); ui.bullet('Recipe', `-O${values.opt}`);
	if (bios) await publishRomBuild(ui, options, progress => captureBios(options, progress));
	else await buildCart(options, manifest, new Map(values.override.map(parseOverride)), values['system-rom']);
}

main().catch(error => { ui.writeOut(`${error instanceof Error ? error.message : String(error)}\n`, 'error'); process.exitCode = 1; });
