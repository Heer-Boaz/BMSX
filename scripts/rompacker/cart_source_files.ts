import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SCENARIO_TEST_SOURCE_SUFFIX } from '../../toolchain/ts/rompack/scenario_test';
import { PROJECT_EXCLUDED_DIRECTORIES } from '../../toolchain/ts/lua/source_paths';

/** The Lua sources below each root. Membership is judged below the root: the folders above it are
 * not the project's. Excluded folders are pruned at any depth, never walked.
 * Only workspace tools such as the linter need the scenario files. */
export function collectCartSourceFiles(roots: readonly string[], scope: 'program' | 'workspace' = 'program'): string[] {
	const files: string[] = [];
	const pending = roots.map(root => resolve(root));
	while (pending.length !== 0) {
		const directory = pending.pop()!;
		for (const entry of readdirSync(directory, { withFileTypes: true })) {
			if (entry.isDirectory()) {
				if (!PROJECT_EXCLUDED_DIRECTORIES.has(entry.name)) pending.push(join(directory, entry.name));
			} else if (entry.isFile() && entry.name.endsWith('.lua')) {
				if (scope === 'program' && entry.name.endsWith(SCENARIO_TEST_SOURCE_SUFFIX)) continue;
				files.push(join(directory, entry.name));
			}
		}
	}
	return files.sort();
}
