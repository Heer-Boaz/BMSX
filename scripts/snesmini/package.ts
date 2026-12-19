import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { crc32 } from 'node:zlib';
import { createCanvas, loadImage } from 'canvas';
import { parseCartridgePackage } from 'bmsx-spec/rompack/image';
import { SYSTEM_ROM_NAME } from '../../toolchain/ts/rompack/system';
import { quotePosixArgument } from '../lib/cli_arguments';
import { cartDistribution } from '../products/cart_distribution';

// A game is an exported Release cart build; its menu art is the cover attached to it.
type MiniCart = { rom: string; title?: string };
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
	coreDirectory: string; hostDirectory: string;
}): Promise<MiniPackage> {
	const { repository, directory, profile, scope } = options;
	const games = scope === 'runtime' ? [] : profile.games;
	const carts = games.map(game => cartDistribution(resolve(game.rom)));
	const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
	// Without games, the runtime installs the BIOS this checkout exports; games bring the BIOS they link against.
	const systems = await Promise.all(scope === 'runtime' ? [readFile(join(repository, 'dist', 'system', `${SYSTEM_ROM_NAME}.rom`))]
		: carts.map(cart => readFile(cart.system)));
	const bios = systems[0], biosDigest = digest(bios);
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
		result.requiredBios = biosDigest;
	} else {
		const core = await realpath(options.coreDirectory), host = await realpath(options.hostDirectory);
		coreAcceptance = await readFile(join(core, 'acceptance.txt'), 'utf8');
		hostAcceptance = await readFile(join(host, 'acceptance.txt'), 'utf8');
		const accepted = coreAcceptance.split('\n');
		if (systems.some(system => digest(system) !== biosDigest) || !accepted.includes(`input_sha256=${biosDigest} system/bmsx-bios.rom`)) {
			throw new Error('Selected products require different BIOS builds. Rebuild them against the BIOS of the SNES Mini core.');
		}
		await stage('root/bmsx_libretro_host', await readFile(join(host, 'bmsx_libretro_host')));
		await stage('root/bmsx_snesmini_input', await readFile(join(host, 'bmsx_snesmini_input')));
		await stage('root/bmsx_libretro.so', await readFile(join(core, 'libretro_bmsx.so')));
		await stage('root/bmsx-bios.rom', bios);
	}
	for (const { code, rom } of options.installed) {
		await stage(posix.join(storage.slice(1), code, 'launch.sh'), Buffer.from(renderCloverLauncher(code, rom)));
	}
	const receipts: { target: string; rom: string }[] = [];
	for (let index = 0; index < games.length; ++index) {
		const cart = carts[index], rom = basename(cart.rom), bytes = await readFile(cart.rom);
		const { target } = cart, cover = join(cart.attachments, 'artwork', 'cover.png');
		const game = {
			target, code: cloverCode(target),
			title: games[index].title ?? parseCartridgePackage(bytes).manifest.title ?? target,
			icon: existsSync(cover) ? cover : join(repository, 'hosts/browser/res/icons/icon-512.png'),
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
		receipts.push({ target: game.target, rom: digest(bytes) });
	}
	await writeFile(join(directory, 'package.json'), JSON.stringify({ games: receipts, files: result.files,
		core: coreAcceptance, host: hostAcceptance, requiredBios: result.requiredBios }, null, 2) + '\n');
	return result;
}
