import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { romCompanion } from '../../toolchain/ts/rompack/build_manifest';
import type { BuildReporter } from '../lib/build_reporter';
import type { CliUi } from '../lib/cli_ui';
import { stageUnit, unitRom, writeCompanion, type PreparedUnit } from './stage';
import { toolchainIdentity } from './system_build';

export type RomPublishOptions = { outputDirectory: string; verbose: boolean; force: boolean };

/** What a unit's last build linked and attached: kept in its project's `.bmsx/link`, a disposable cache. */
type BuildInputs = { link: string; attachments: string };

function digest(header: unknown, files: readonly (readonly [name: unknown, bytes: Uint8Array])[]): string {
	const hash = createHash('sha256').update(JSON.stringify(header));
	for (const [name, bytes] of files) hash.update(JSON.stringify([name, bytes.length])).update(bytes);
	return hash.digest('hex');
}

/** Everything the unit's link reads: the toolchain, the recipe, where the build is written, the
 * libraries, every captured file by name and the BIOS. A debug index records its Lua's times. */
function linkDigest(unit: PreparedUnit, output: string): string {
	const { inputs, recipe } = unit;
	const files = [...inputs.files.keys()].sort().map(path => {
		const file = inputs.files.get(path)!;
		return [[relative(process.cwd(), path), recipe.debug && path.endsWith('.lua') ? file.modifiedMs : 0], file.bytes] as const;
	});
	return digest([toolchainIdentity(), recipe, unit.linkRoot, output, inputs.libraries?.libraries],
		unit.bios === undefined ? files : [...files, ['bios', unit.bios.bytes]]);
}

/** Build the unit into the output folder unless its last build there was of the same inputs and every
 * output is in place. A build is made in a folder inside the output folder, and each ROM with its
 * companion folder moves into place once it has succeeded: a failed build leaves the previous one.
 * Attachments are no input of the link: changed ones are published without linking again. A cart
 * brings the BIOS it links against under `system/`. */
export async function publishRomBuild(ui: CliUi, options: RomPublishOptions,
	capture: (progress: BuildReporter) => Promise<PreparedUnit>): Promise<void> {
	const output = resolve(options.outputDirectory);
	const progress = ui.createProgress(options.verbose);
	let root: string | undefined;
	try {
		const unit = await capture(progress.report);
		const rom = unitRom(unit), companion = romCompanion(rom);
		const record = join(unit.recipe.projectRoot, '.bmsx', 'link', `${basename(rom, '.rom')}.inputs`);
		const current: BuildInputs = { link: linkDigest(unit, output), attachments: digest(output, unit.attachments.map(({ file, bytes }) => [file, bytes])) };
		const previous: BuildInputs | undefined = existsSync(record) ? JSON.parse(await readFile(record, 'utf8')) : undefined;
		const missing = (file: string) => !existsSync(join(output, file));
		const link = options.force || previous?.link !== current.link || missing(rom) || missing(`${companion}/index.bin`);
		const attach = link || previous?.attachments !== current.attachments || unit.attachments.some(({ file }) => missing(`${companion}/${file}`));
		const bios = unit.bios === undefined ? undefined : join('system', basename(unit.bios.path));
		// A BIOS linked from its place in the output folder stays there.
		const copyBios = bios !== undefined && resolve(unit.bios!.path) !== join(output, bios)
			&& (link || missing(bios) || missing(romCompanion(bios)));
		if (attach || copyBios) {
			await mkdir(output, { recursive: true });
			root = await mkdtemp(join(output, '.build-'));
			if (link) await stageUnit(unit, root, progress.report);
			else if (attach) await writeCompanion(root, rom, [{ file: 'index.bin', bytes: await readFile(join(output, companion, 'index.bin')) }, ...unit.attachments]);
			if (copyBios) {
				await cp(unit.bios!.path, join(root, bios));
				await cp(romCompanion(unit.bios!.path), join(root, romCompanion(bios)), { recursive: true });
			}
			progress.report({ type: 'phase', message: 'Write output' });
			for (const file of bios === undefined ? [rom] : [rom, bios]) {
				await mkdir(dirname(join(output, file)), { recursive: true });
				if (existsSync(join(root, romCompanion(file)))) {
					await rm(join(output, romCompanion(file)), { recursive: true, force: true });
					await rename(join(root, romCompanion(file)), join(output, romCompanion(file)));
				}
				if (existsSync(join(root, file))) await rename(join(root, file), join(output, file));
			}
			await mkdir(dirname(record), { recursive: true });
			await writeFile(record, JSON.stringify(current));
		}
		progress.finish(link ? 'Build written' : attach || copyBios ? 'Output updated' : 'Up to date');
		ui.bullet('Target', unit.target);
	} catch (error) {
		progress.fail();
		throw error;
	} finally { if (root !== undefined) await rm(root, { recursive: true, force: true }); }
}
