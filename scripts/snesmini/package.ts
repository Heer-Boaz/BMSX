import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join, posix, relative, resolve } from 'node:path';
import { crc32 } from 'node:zlib';
import { createCanvas, loadImage } from 'canvas';
import { parseCartridgePackage } from 'bmsx-spec/rompack/image';
import type { RomArtifact } from '../../toolchain/ts/rompack/build_manifest';
import { quotePosixArgument } from '../lib/cli_arguments';
import { RomArtifactStore } from '../rompacker/artifacts';

// A game is a cart project folder; its menu art is the cover its build publishes.
type MiniCart = { project: string; title?: string; artifact?: string };
type MiniGame = { target: string; code: string; title: string; icon: string };

export type MiniProfile = { console: string; collection: string; folder: string; games: readonly MiniCart[] };
export type MiniFile = { path: string; digest: string; size: number };
export type MiniPackage = { directory: string; games: MiniGame[]; files: MiniFile[]; saves: string[]; requiredBios?: string };

export type InstalledMiniCart = { code: string; rom: string };

// Hakchi2-CE NesApplication.GenerateCode, keyed on the cart name so rebuilding
// a ROM doesn't create a second menu entry.
export function cloverCode(target: string): string {
	const hash = crc32(target);
	let code = 'CLV-S-';
	for (let shift = 0; shift <= 20; shift += 5) code += String.fromCharCode(65 + (hash >>> shift) % 26);
	return code;
}

/** Hakchi's collection uses /var/games; linked sync rewrites media paths into .storage.
 * Reference: TeamShinkansen/Hakchi2-CE v3.9.3, NesApplication.CopyToSyncLinked. */
export function renderCloverDesktop(game: MiniGame, mediaRoot: string): string {
	return `[Desktop Entry]\nType=Application\n`
		+ `Exec=/bin/sh ${mediaRoot}/${game.code}/launch.sh\n`
		+ `Path=/var/saves/${game.code}\nName=${game.title}\nIcon=${mediaRoot}/${game.code}/${game.code}.png\n\n`
		+ `[X-CLOVER Game]\nCode=${game.code}\nTestID=0\nID=0\nPlayers=1\nSimultaneous=0\n`
		+ `ReleaseDate=1900-01-01\nSaveCount=0\nSortRawTitle=${game.title.toLowerCase()}\nSortRawPublisher=BOAZ\nCopyright=\n`;
}

function renderCloverLauncher(code: string, rom: string): string {
	// Clover's arguments are parsed separately from the host's own options.
	return '#!/bin/sh\n'
		+ 'directory=$(dirname "$0")\ntrap \'\' HUP\nuistop || exit "$?"\n'
		+ `/root/bmsx_libretro_host "$directory"/${quotePosixArgument(rom)} --core /root/bmsx_libretro.so --system-dir /root `
		+ `--save-dir ${quotePosixArgument(`/var/saves/${code}`)} --backend gles2 --rewind off --core-option bmsx_gamepad_hold_action exit --clover "$@" > ${quotePosixArgument(`/var/log/bmsx-${code}.log`)} 2>&1\n`
		+ 'result=$?\nuistart\nexit "$result"\n';
}

export async function prepareMiniPackage(options: {
	repository: string; directory: string; profile: MiniProfile; scope: 'game' | 'runtime' | 'all'; installed: readonly InstalledMiniCart[];
	store: RomArtifactStore; coreDirectory: string; hostDirectory: string;
}): Promise<MiniPackage> {
	const { repository, directory, profile, store, scope } = options;
	const games = scope === 'runtime' ? [] : profile.games;
	const current = await store.currentArtifacts();
	const selected: RomArtifact[] = [];
	for (const game of games) {
		if (game.artifact !== undefined) { selected.push(await store.read(game.artifact)); continue; }
		const projectRoot = relative(process.cwd(), resolve(game.project)) || '.';
		const artifact = current.find(artifact => artifact.recipe.domain === 'cart' && !artifact.recipe.debug
			&& artifact.recipe.optLevel === 3 && artifact.recipe.projectRoot === projectRoot);
		if (artifact === undefined) throw new Error(`Build the Release cartridge ${game.project} first, or use --build.`);
		selected.push(artifact);
	}
	const systems = await Promise.all([...new Set(selected.map(cart => cart.systemId!))].map(id => store.read(id)));
	const result: MiniPackage = { directory, games: [], files: [], saves: [] };
	async function stage(path: string, bytes: Buffer): Promise<void> {
		const destination = join(directory, path);
		await mkdir(dirname(destination), { recursive: true });
		await writeFile(destination, bytes);
		result.files.push({ path, digest: createHash('sha256').update(bytes).digest('hex'), size: bytes.length });
	}
	const storage = `/var/lib/hakchi/games/${profile.console}/.storage`;
	let coreAcceptance: string, hostAcceptance: string;
	if (scope === 'game') {
		result.requiredBios = systems[0].outputs.find(output => output.file.endsWith('.rom'))!.digest;
	} else {
		const core = await realpath(options.coreDirectory), host = await realpath(options.hostDirectory);
		coreAcceptance = await readFile(join(core, 'acceptance.txt'), 'utf8');
		hostAcceptance = await readFile(join(host, 'acceptance.txt'), 'utf8');
		const accepted = coreAcceptance.split('\n');
		const system = scope === 'runtime'
			? current.find(item => item.recipe.domain === 'system' && !item.recipe.debug
				&& item.recipe.optLevel === 3 && item.recipe.projectRoot === 'machine/bios')
			: systems[0];
		if (!system) throw new Error('Build the SNES Mini core with its matching BIOS first, or use --build.');
		const bios = system.outputs.find(output => output.file.endsWith('.rom'))!;
		if (systems.some(artifact => artifact.outputs.find(output => output.file.endsWith('.rom'))!.digest !== bios.digest)
			|| !accepted.includes(`input_sha256=${bios.digest} system/bmsx-bios.rom`)) {
			throw new Error('Selected products require different BIOS builds. Rebuild them together with --build.');
		}
		await stage('root/bmsx_libretro_host', await readFile(join(host, 'bmsx_libretro_host')));
		await stage('root/bmsx_snesmini_input', await readFile(join(host, 'bmsx_snesmini_input')));
		await stage('root/bmsx_libretro.so', await readFile(join(core, 'libretro_bmsx.so')));
		await stage('root/bmsx-bios.rom', await readFile(join(store.directory(system.id), bios.file)));
	}
	for (const { code, rom } of options.installed) {
		await stage(posix.join(storage.slice(1), code, 'launch.sh'), Buffer.from(renderCloverLauncher(code, rom)));
	}
	const receipts: { target: string; artifact: string }[] = [];
	for (let index = 0; index < games.length; ++index) {
		const cart = games[index], artifact = selected[index];
		const output = artifact.outputs.find(output => output.file.endsWith('.rom'))!;
		const rom = basename(output.file), bytes = await readFile(join(store.directory(artifact.id), output.file));
		const target = basename(resolve(cart.project));
		const game = {
			target, code: cloverCode(target),
			title: cart.title ?? parseCartridgePackage(bytes).manifest.title ?? target,
			icon: artifact.outputs.some(output => output.file === 'artwork/cover.png') ? join(store.directory(artifact.id), 'artwork/cover.png')
				: join(repository, 'hosts/browser/res/icons/icon-512.png'),
		};
		result.games.push(game);
		const metadata = Buffer.from(JSON.stringify({ System: 'BMSX', Core: '', OriginalFilename: rom,
			OriginalCrc32: crc32(bytes), CustomCoverArt: true }, null, 2) + '\n');
		const image = await loadImage(game.icon);
		const covers: { file: string; bytes: Buffer }[] = [];
		// Clover front and thumbnail limits match Hakchi's NesMenuElementBase.SetImage.
		for (const [suffix, maxWidth, maxHeight] of [['', 228, 204], ['_small', 40, 40]] as const) {
			const scale = Math.min(maxWidth / image.width, maxHeight / image.height, suffix === '_small' ? 1 : Infinity);
			const width = Math.round(image.width * scale), height = Math.round(image.height * scale);
			const canvas = createCanvas(width, height), context = canvas.getContext('2d');
			context.imageSmoothingEnabled = false;
			context.drawImage(image, 0, 0, width, height);
			covers.push({ file: `${game.code}${suffix}.png`, bytes: canvas.toBuffer('image/png') });
		}
		const media = [{ file: rom, bytes }, { file: 'metadata.json', bytes: metadata },
			{ file: 'launch.sh', bytes: Buffer.from(renderCloverLauncher(game.code, rom)) }, ...covers];
		for (const file of media) {
			await stage(posix.join(storage.slice(1), game.code, file.file), file.bytes);
		}
		await stage(`var/lib/hakchi/games/${profile.console}/${profile.folder}/${game.code}/${game.code}.desktop`,
			Buffer.from(renderCloverDesktop(game, storage)));
		result.saves.push(`/var/saves/${game.code}`);
		receipts.push({ target: game.target, artifact: artifact.id });
	}
	await writeFile(join(directory, 'package.json'), JSON.stringify({ games: receipts, files: result.files,
		core: coreAcceptance, host: hostAcceptance, requiredBios: result.requiredBios }, null, 2) + '\n');
	return result;
}
