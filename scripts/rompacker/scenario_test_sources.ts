import { join, relative } from 'node:path';

import type { RomAsset } from '../../toolchain/ts/rompack/assets';
import {
	SCENARIO_TEST_SOURCE_SUFFIX,
	scenarioTestAssetId,
} from '../../toolchain/ts/rompack/scenario_test';
import { collectCartSourceFiles } from './cart_source_files';
import type { RomInputFile } from './build_inputs';
import { normalizeVirtualRootPath, resolveVirtualSourcePath } from './rombuilder';

export function collectScenarioTestSourceFiles(projectRootPath: string): string[] {
	return collectCartSourceFiles([projectRootPath, join('tests', projectRootPath)])
		.filter(path => path.endsWith(SCENARIO_TEST_SOURCE_SUFFIX));
}

export function buildScenarioTestSourceAssets(sources: readonly RomInputFile[], projectRootPath?: string): RomAsset[] {
	const assets = new Array<RomAsset>(sources.length);
	const virtualRoot = normalizeVirtualRootPath(projectRootPath);
	for (let index = 0; index < sources.length; index += 1) {
		const file = sources[index];
		const workspacePath = relative(process.cwd(), file.path).replace(/\\/g, '/');
		const sourcePath = resolveVirtualSourcePath(file.path, virtualRoot);
		assets[index] = {
			resid: scenarioTestAssetId(sourcePath),
			type: 'lua',
			program_module: false,
			buffer: file.bytes,
			source_path: sourcePath,
			normalized_source_path: workspacePath,
			update_timestamp: file.modifiedMs,
		};
	}
	return assets;
}
