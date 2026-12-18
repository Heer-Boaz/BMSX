import { join } from 'node:path';

import { SCENARIO_TEST_SOURCE_SUFFIX } from '../../toolchain/ts/rompack/scenario_test';
import { collectCartSourceFiles } from './cart_source_files';

export function collectScenarioTestSourceFiles(projectRootPath: string): string[] {
	return collectCartSourceFiles([projectRootPath, join('tests', projectRootPath)])
		.filter(path => path.endsWith(SCENARIO_TEST_SOURCE_SUFFIX));
}
