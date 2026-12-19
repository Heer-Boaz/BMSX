import { createHash } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { romCompanion } from '../../toolchain/ts/rompack/build_manifest';
import type { BuildReporter } from '../lib/build_reporter';
import type { CliUi } from '../lib/cli_ui';
import { stageUnit, unitRom, writeCompanion, type PreparedUnit } from './stage';
import { toolchainIdentity } from './system_build';

export type RomPublishOptions = { outputDirectory: string; verbose: boolean; force: boolean };

/** What a unit's last build linked and attached, and the files it left in the output folder: kept in
 * its project's `.bmsx/link`, a disposable cache. */
type BuildInputs = { link: string; attachments: string; outputs: string };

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

/** The files of the ROMs `roms` and their companion folders in the output folder, as the file system
 * knows them: a missing file, or one another build wrote, differs. */
function outputState(output: string, roms: readonly string[]): string {
	const files = roms.flatMap(rom => existsSync(join(output, romCompanion(rom)))
		? [rom, ...readdirSync(join(output, romCompanion(rom)), { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
			.map(entry => relative(output, join(entry.parentPath, entry.name)))]
		: [rom]);
	return JSON.stringify(files.sort().map(file => {
		const stat = statSync(join(output, file), { bigint: true, throwIfNoEntry: false });
		return stat === undefined ? [file] : [file, String(stat.size), String(stat.mtimeNs), String(stat.ino)];
	}));
}

/** Build the unit into the output folder unless its last build was of the same inputs and its outputs
 * are there as it left them. A build is made in a folder inside the output folder, and each ROM with its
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
		const bios = unit.bios === undefined ? undefined : join('system', basename(unit.bios.path));
		// A BIOS linked from its place in the output folder stays there; a copied one is the build's output.
		const copied = bios !== undefined && resolve(unit.bios!.path) !== join(output, bios) ? bios : undefined;
		const roms = copied === undefined ? [rom] : [rom, copied];
		const link = linkDigest(unit, output), attachments = digest(output, unit.attachments.map(({ file, bytes }) => [file, bytes]));
		const previous: BuildInputs | undefined = existsSync(record) ? JSON.parse(await readFile(record, 'utf8')) : undefined;
		// Outputs another build replaced, or that are missing, are made again.
		const relink = options.force || previous?.link !== link || previous?.outputs !== outputState(output, roms);
		const attach = relink || previous?.attachments !== attachments;
		if (attach) {
			await mkdir(output, { recursive: true });
			root = await mkdtemp(join(output, '.build-'));
			if (!relink) await writeCompanion(root, rom, [{ file: 'index.bin', bytes: await readFile(join(output, companion, 'index.bin')) }, ...unit.attachments]);
			else {
				await stageUnit(unit, root, progress.report);
				if (copied !== undefined) {
					await cp(unit.bios!.path, join(root, copied));
					await cp(romCompanion(unit.bios!.path), join(root, romCompanion(copied)), { recursive: true });
				}
			}
			progress.report({ type: 'phase', message: 'Write output' });
			for (const file of roms) {
				await mkdir(dirname(join(output, file)), { recursive: true });
				if (existsSync(join(root, romCompanion(file)))) {
					await rm(join(output, romCompanion(file)), { recursive: true, force: true });
					await rename(join(root, romCompanion(file)), join(output, romCompanion(file)));
				}
				if (existsSync(join(root, file))) await rename(join(root, file), join(output, file));
			}
			await mkdir(dirname(record), { recursive: true });
			await writeFile(record, JSON.stringify({ link, attachments, outputs: outputState(output, roms) } satisfies BuildInputs));
		}
		progress.finish(relink ? 'Build written' : attach ? 'Output updated' : 'Up to date');
		ui.bullet('Target', unit.target);
	} catch (error) {
		progress.fail();
		throw error;
	} finally { if (root !== undefined) await rm(root, { recursive: true, force: true }); }
}
