import { cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { romCompanion, type RomArtifact } from '../../toolchain/ts/rompack/build_manifest';
import type { BuildReporter } from '../lib/build_reporter';
import type { CliUi } from '../lib/cli_ui';

export type RomPublishOptions = { outputDirectory: string; verbose: boolean };

/** Build into a folder inside the output folder and, once the build has succeeded, move each of its ROMs
 * with its companion folder into place: a failed build leaves the previous one. A cart's build brings the
 * BIOS it links against under `system/`. */
export async function publishRomBuild(ui: CliUi, options: RomPublishOptions,
	build: (root: string, progress: BuildReporter) => Promise<{ artifact: RomArtifact; system?: string }>): Promise<void> {
	const output = resolve(options.outputDirectory);
	await mkdir(output, { recursive: true });
	const root = await mkdtemp(join(output, '.build-'));
	const progress = ui.createProgress(options.verbose);
	try {
		const { artifact, system } = await build(root, progress.report);
		const roms = [artifact.rom.file];
		if (system !== undefined) {
			const bios = join('system', basename(system));
			// A BIOS linked from its place in the output folder stays there.
			if (resolve(system) !== join(output, bios)) {
				await cp(system, join(root, bios));
				await cp(romCompanion(system), join(root, romCompanion(bios)), { recursive: true });
				roms.push(bios);
			}
		}
		progress.report({ type: 'phase', message: 'Write output' });
		for (const rom of roms) {
			await mkdir(dirname(join(output, rom)), { recursive: true });
			await rm(join(output, romCompanion(rom)), { recursive: true, force: true });
			await rename(join(root, romCompanion(rom)), join(output, romCompanion(rom)));
			await rename(join(root, rom), join(output, rom));
		}
		progress.finish('Build written');
		ui.bullet('Target', artifact.target);
	} catch (error) {
		progress.fail();
		throw error;
	} finally { await rm(root, { recursive: true, force: true }); }
}
