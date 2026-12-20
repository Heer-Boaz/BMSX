import { spawnSync } from 'node:child_process';
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const directory = 'dist/release';

export async function stageRelease(name: string): Promise<string> {
	const stage = join(directory, name);
	await rm(stage, { recursive: true, force: true });
	await mkdir(stage, { recursive: true });
	return stage;
}

export async function packRelease(stage: string, manifest: { name: string; bin: Record<string, string>; [key: string]: unknown }): Promise<string> {
	// npm sets these modes at install time, but an existing npm link sees the rebuilt files directly.
	for (const file of Object.values(manifest.bin)) await chmod(join(stage, file), 0o777 & ~process.umask());
	await writeFile(join(stage, 'package.json'), JSON.stringify({ version: '0.0.0', ...manifest }, null, '\t') + '\n');
	const packed = spawnSync(process.execPath, [process.env.npm_execpath, 'pack', '--json', '--pack-destination', resolve(directory)], { cwd: stage, encoding: 'utf8' });
	if (packed.error) throw packed.error;
	if (packed.status !== 0) throw new Error(packed.stderr);
	return join(directory, (JSON.parse(packed.stdout) as Record<string, { filename: string }>)[manifest.name].filename);
}
