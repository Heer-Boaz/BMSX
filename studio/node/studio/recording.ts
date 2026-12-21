import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RecordingHost } from '../../workbench/services/execution/recording';

export function nodeRecordingHost(root: string): RecordingHost {
	const directory = join(root, '.bmsx', 'recordings');
	return {
		async prepareCodecs() {
			await import('@napi-rs/webcodecs/polyfill');
		},
		async save(name, mp4) {
			await mkdir(directory, { recursive: true });
			const path = join(directory, name);
			await writeFile(path, new Uint8Array(mp4), { flag: 'wx' });
			return path;
		},
	};
}
