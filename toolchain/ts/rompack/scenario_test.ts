export const SCENARIO_TEST_ASSET_ID_PREFIX = '__bmsx_scenario_test__/';
export const SCENARIO_TEST_SOURCE_SUFFIX = '_assert.lua';

export type ScenarioTestSource = {
	sourcePath: string;
	source: string;
};

export function scenarioTestAssetId(sourcePath: string): string {
	return `${SCENARIO_TEST_ASSET_ID_PREFIX}${sourcePath}`;
}

/** Tooling names a test scenario's source by this id. */
export function isScenarioTestAsset(asset: { readonly resid: string }): boolean {
	return asset.resid.startsWith(SCENARIO_TEST_ASSET_ID_PREFIX);
}
