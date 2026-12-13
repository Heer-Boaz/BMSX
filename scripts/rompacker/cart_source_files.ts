import { relative, resolve } from 'node:path';
import { collectSourceFiles } from '../lib/file_scan';
import { isRuntimeLuaSourcePath } from '../../toolchain/ts/lua/source_paths';

const CART_SOURCE_EXTENSIONS = new Set(['.lua']);

export function collectCartSourceFiles(roots: readonly string[]): string[] {
	const cartFiles: string[] = [];
	for (let rootIndex = 0; rootIndex < roots.length; rootIndex += 1) {
		// Membership is judged below the project root; the folders above it are not the project's.
		const root = resolve(roots[rootIndex]);
		const files = collectSourceFiles([root], CART_SOURCE_EXTENSIONS);
		for (let index = 0; index < files.length; index += 1) {
			const file = files[index];
			if (isRuntimeLuaSourcePath(relative(root, file))) {
				cartFiles.push(file);
			}
		}
	}
	return cartFiles.sort();
}
