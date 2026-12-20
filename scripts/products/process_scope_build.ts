import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { msvcEnvironment } from '../lib/msvc';

const execute = promisify(execFile);

export const STUDIO_NATIVE = 'studio/node/codex/process_scope/bin';

export async function buildStudioChat(debug: boolean): Promise<string> {
	if (process.platform !== 'win32' && process.platform !== 'linux') {
		throw new Error(`The Studio chat helper does not support ${process.platform}.`);
	}
	await mkdir(STUDIO_NATIVE, { recursive: true });
	const native = 'studio/node/codex/process_scope/native';
	const windows = process.platform === 'win32';
	const binary = join(STUDIO_NATIVE, `process-scope-${process.platform}-${process.arch}${windows ? '.exe' : ''}`);
	if (windows) {
		const source = join(native, 'scope_windows.cpp');
		await mkdir('dist', { recursive: true });
		await execute('cl.exe', ['/nologo', '/std:c++17', debug ? '/Od' : '/O2', '/EHsc', '/W4', '/WX', '/MT', source,
			`/Fe:${binary}`, `/Fo:${join('dist', 'scope.obj')}`], { env: await msvcEnvironment(), windowsHide: true });
	} else {
		const source = join(native, 'scope_linux.cpp');
		await execute(process.env.CXX ?? 'c++', ['-std=c++17', ...(debug ? ['-O0', '-g'] : ['-O2', '-s']), '-Wall', '-Wextra', '-Werror',
			source, join(native, 'linux_unit.cpp'), '-lsystemd', '-o', binary]);
	}
	return binary;
}
