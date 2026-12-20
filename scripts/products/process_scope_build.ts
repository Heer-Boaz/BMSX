import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { msvcEnvironment } from '../lib/msvc';
import { packRelease, stageRelease } from './release_package';

const execute = promisify(execFile);

// The helper isn't a user command. Studio resolves the package entry as an executable path.
export async function packStudioChat(debug: boolean): Promise<string> {
	if (process.platform !== 'win32' && process.platform !== 'linux') {
		throw new Error(`The Studio chat helper does not support ${process.platform}.`);
	}
	const name = 'bmsx-studio-chat';
	const stage = await stageRelease(name);
	const native = 'studio/node/codex/process_scope/native';
	const windows = process.platform === 'win32';
	const file = windows ? 'process-scope.exe' : 'process-scope';
	const binary = join(stage, file);
	if (windows) {
		const source = join(native, 'scope_windows.cpp');
		await execute('cl.exe', ['/nologo', '/std:c++17', debug ? '/Od' : '/O2', '/EHsc', '/W4', '/WX', '/MT', source,
			`/Fe:${binary}`, `/Fo:${join('dist', 'release', 'scope.obj')}`], { env: await msvcEnvironment(), windowsHide: true });
	} else {
		const source = join(native, 'scope_linux.cpp');
		await execute(process.env.CXX ?? 'c++', ['-std=c++17', ...(debug ? ['-O0', '-g'] : ['-O2', '-s']), '-Wall', '-Wextra', '-Werror',
			source, join(native, 'linux_unit.cpp'), '-lsystemd', '-o', binary]);
	}
	return packRelease(stage, {
		name, bin: {}, exports: './' + file, os: [process.platform], cpu: [process.arch],
	});
}
