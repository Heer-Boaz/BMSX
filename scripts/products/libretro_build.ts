import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { packRelease, stageRelease } from './release_package';

export type LibretroTarget = 'libretro-wsl' | 'libretro-win';

const LIBRETRO_CORE_BASENAME = 'libretro_bmsx';
const LIBRETRO_ENTRY_PATH = join(process.cwd(), 'hosts', 'libretro', 'entry.cpp');

function runCommand(command: string, args: string[]): void {
	const result = spawnSync(command, args, { stdio: 'inherit' });
	if (result.error) throw result.error;
	if (result.status !== 0) {
		throw new Error(`Command failed: ${command} ${args.join(' ')}`);
	}
}

function libretroCoreFilename(target: LibretroTarget): string {
	return `${LIBRETRO_CORE_BASENAME}${target === 'libretro-win' ? '.dll' : '.so'}`;
}

function buildLibretroCore(
	target: LibretroTarget,
	debug: boolean,
): string {
	const buildType = debug ? 'Debug' : 'Release';
	const buildDirectory = target === 'libretro-win' ? 'build-libretro-win' : 'build-libretro-wsl';
	const configureArguments = [
		'-S', 'machine/cpp',
		'-B', buildDirectory,
		'-DBMSX_BUILD_LIBRETRO=ON',
		'-DBMSX_BUILD_LIBRETRO_HOST=OFF',
	];
	if (target === 'libretro-wsl') {
		configureArguments.push('-G', 'Ninja', `-DCMAKE_BUILD_TYPE=${buildType}`,
			'-DCMAKE_C_COMPILER_LAUNCHER=ccache', '-DCMAKE_CXX_COMPILER_LAUNCHER=ccache',
			'-DCMAKE_INTERPROCEDURAL_OPTIMIZATION_RELEASE=ON');
	} else {
		if (process.platform !== 'win32') throw new Error('libretro-win requires Windows with MSVC build tools.');
		// RetroArch supplies the frontend. No SDL screenshots or external GLES DLLs.
		configureArguments.push('-A', 'x64', '-DBMSX_ENABLE_GLES2=OFF', '-DBMSX_ENABLE_ZLIB=OFF');
	}
	runCommand('cmake', configureArguments);
	runCommand('cmake', [
		'--build',
		buildDirectory,
		'--target',
		'bmsx_libretro',
		'--config',
		buildType,
		'--parallel',
		String(os.cpus().length),
	]);
	return join(buildDirectory, target === 'libretro-win' ? buildType : '', libretroCoreFilename(target));
}

function extractLibretroConstant(source: string, constantName: string): string {
	const match = source.match(new RegExp(`\\b${constantName}\\b\\s*=\\s*"([^"]+)"`));
	if (!match) {
		throw new Error(`Libretro constant "${constantName}" was not found in ${LIBRETRO_ENTRY_PATH}.`);
	}
	return match[1];
}

export async function buildLibretroProduct(target: LibretroTarget, debug: boolean): Promise<string> {
	const binary = buildLibretroCore(target, debug);
	const entrySource = await readFile(LIBRETRO_ENTRY_PATH, 'utf8');
	const coreName = extractLibretroConstant(entrySource, 'CORE_NAME');
	const coreVersion = extractLibretroConstant(entrySource, 'CORE_VERSION');
	const supportedExtensions = extractLibretroConstant(entrySource, 'VALID_EXTENSIONS');
	const distDirectory = join(process.cwd(), 'dist');
	const filename = libretroCoreFilename(target);

	await mkdir(distDirectory, { recursive: true });
	await copyFile(
		binary,
		join(distDirectory, filename),
	);
	await writeFile(
		join(distDirectory, `${LIBRETRO_CORE_BASENAME}.info`),
		[
			`display_name = "${coreName}"`,
			`display_version = "${coreVersion}"`,
			`corename = "${coreName}"`,
			`supported_extensions = "${supportedExtensions}"`,
			'supports_no_game = "true"',
			'',
		].join('\n'),
		'utf8',
	);
	return filename;
}

export async function packLibretro(platform: 'linux' | 'win32'): Promise<string> {
	const name = `bmsx-libretro-${platform}-x64`;
	const stage = await stageRelease(name);
	const core = libretroCoreFilename(platform === 'linux' ? 'libretro-wsl' : 'libretro-win');
	for (const file of [core, `${LIBRETRO_CORE_BASENAME}.info`]) {
		await copyFile(join('dist', file), join(stage, file));
	}
	const manifest = { name, os: [platform], cpu: ['x64'] };
	if (platform === 'win32') return packRelease(stage, { ...manifest, bin: {} });
	// The SDL host is also the native headless runner with SDL_VIDEODRIVER=dummy.
	await copyFile('dist/bmsx_libretro_host.wsl', join(stage, 'bmsx_libretro_host.wsl'));
	await copyFile('hosts/libretro_host/headless.sh', join(stage, 'headless.sh'));
	return packRelease(stage, { ...manifest, libc: ['glibc'], bin: { 'bmsx-libretro': './headless.sh' } });
}
