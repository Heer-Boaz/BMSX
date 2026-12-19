import { execFile, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { createCliUi } from '../lib/cli_ui';
import { deployMiniPackage, installedMiniCarts } from './device';
import { updateHakchiCollection } from './hakchi';
import { prepareMiniPackage, type MiniProfile } from './package';

const repository = resolve(import.meta.dirname, '../..');
const ui = createCliUi({ bannerTitle: 'BMSX SNES MINI', labelWidth: 14 });

async function main(): Promise<void> {
	const { values } = parseArgs({ options: {
		'hakchi-dir': { type: 'string' }, ssh: { type: 'string' },
		profile: { type: 'string' },
		'core-dir': { type: 'string', default: join(repository, 'dist/snesmini/core/current') },
		'host-dir': { type: 'string', default: join(repository, 'dist/snesmini/host/current') },
		game: { type: 'string' }, 'runtime-only': { type: 'boolean' },
		build: { type: 'boolean', default: false },
		'collection-only': { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h' },
	} });
	if (values.help) {
		ui.writeOut('Usage: bmsx-snesmini --profile <file> --ssh root@<mini-address> [--game <cart.rom> | --runtime-only] [--build] [--hakchi-dir <directory>]\n'
			+ '  --game <rom>        Install any exported Release cartridge against the BIOS on the Mini.\n'
			+ '  --runtime-only      Install core, BIOS, host, input proxy and refresh existing launchers.\n'
			+ '  --build             Build the core and host first (BMSX checkout only).\n'
			+ '  --hakchi-dir <dir>  Also update this PC Hakchi collection; close Hakchi only for this option.\n'
			+ '  --collection-only  With --hakchi-dir, update only the PC collection, not the mini.\n'
			+ '  --profile <file>    The deployment: console, collection, menu folder and games (exported Release cartridges).\n'
			+ '  --core-dir/--host-dir select existing completed builds of the core and host.\n');
		return;
	}
	if (values.profile === undefined) throw new Error('Specify --profile <file>.');
	if (values['collection-only'] ? values['hakchi-dir'] === undefined : values.ssh === undefined) {
		throw new Error('Specify --ssh, or use --hakchi-dir with --collection-only.');
	}
	if (values['hakchi-dir'] !== undefined && (process.platform === 'win32' || process.env.WSL_DISTRO_NAME !== undefined)) {
		await promisify(execFile)(process.platform === 'win32' ? 'powershell' : 'powershell.exe',
			['-NoProfile', '-NonInteractive', '-Command', "if (Get-Process hakchi -ErrorAction SilentlyContinue) { Write-Error 'Close Hakchi before deploying; its in-memory collection would overwrite the new selection.'; exit 1 }"]);
	}
	if (values['runtime-only'] && (values.game !== undefined || values['hakchi-dir'] !== undefined)) {
		throw new Error('--runtime-only cannot be combined with --game or --hakchi-dir.');
	}
	const scope = values['runtime-only'] ? 'runtime' : values.game !== undefined ? 'game' : 'all';
	const profile: MiniProfile = JSON.parse(await readFile(resolve(values.profile), 'utf8'));
	if (values.game !== undefined) {
		const rom = resolve(values.game);
		profile.games = [profile.games.find(game => resolve(game.rom) === rom) ?? { rom: values.game }];
	}
	if (values.build && scope !== 'game') {
		for (const [command, ...args] of [['make', 'libretro-snesmini'], ['make', 'libretro-host-snesmini']]) {
			const result = spawnSync(command, args, { stdio: 'inherit', cwd: repository });
			if (result.error !== undefined) throw result.error;
			if (result.status !== 0) throw new Error(`Build failed: ${command} ${args.join(' ')}`);
		}
	}
	const installed = scope === 'runtime' ? await installedMiniCarts(values.ssh, profile.console) : [];
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-mini-'));
	try {
		const bundle = await prepareMiniPackage({ repository,
			directory, profile, scope, installed, coreDirectory: resolve(values['core-dir']), hostDirectory: resolve(values['host-dir']) });
		if (values['hakchi-dir'] !== undefined) {
			await updateHakchiCollection({ hakchiDirectory: resolve(values['hakchi-dir']), profile, bundle });
			ui.ok(`Hakchi collection updated: ${bundle.games.map(game => game.title).join(', ')}`);
		}
		if (!values['collection-only']) ui.ok(await deployMiniPackage(values.ssh, bundle, join(import.meta.dirname, 'install_hakchi.sh')));
	} finally { await rm(directory, { recursive: true, force: true }); }
}

main().catch(error => { ui.writeOut(`${error instanceof Error ? error.message : String(error)}\n`, 'error'); process.exitCode = 1; });
