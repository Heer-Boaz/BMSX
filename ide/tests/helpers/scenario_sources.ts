import type {
	LuaSourceRecord,
	LuaSourceRegistry,
} from '../../runtime/source_registry';
import { createLuaSourceRegistry, registerLuaSourceRecord } from '../../runtime/source_registry';
import type { RuntimeSourceState } from '../../runtime/sources';
import { scenarioTestAssetId } from '../../../toolchain/ts/rompack/scenario_test';
import { createLoadedTestRuntimeSourceState, createTestRuntimeSourceState } from './runtime_sources';
import type { ScenarioMediaFixture } from '../../../cartlib/tests/helpers/scenario_media';
import { EditorTextModelService } from '../../editor/model/model_service';
import { OffscreenMachine } from '../../common/offscreen_machine';
import { TestInput } from '../../testing/input';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { captureRuntimeMachineState } from '../../../machine/ts/machine/runtime/machine_state';

function scenarioSourceRegistry(
	projectRootPath: string,
	records: readonly LuaSourceRecord[],
): LuaSourceRegistry {
	const registry = createLuaSourceRegistry(projectRootPath, '');
	for (let index = 0; index < records.length; index += 1) {
		registerLuaSourceRecord(registry, records[index]);
	}
	return registry;
}

export function createScenarioTestSourceRecord(
	path: string,
	timestamp: number,
	source = `return { kind = 'unit', tests = { sample = function() end } }`,
	normalizedSourcePath = `carts/nemesis_s/${path}`,
): LuaSourceRecord {
	return {
		resid: scenarioTestAssetId(path),
		type: 'lua',
		src: source,
		base_src: source,
		base_update_timestamp: timestamp,
		source_path: path,
		normalized_source_path: normalizedSourcePath,
		module_path: path.slice(0, -4),
		update_timestamp: timestamp,
		generated: false,
		sourceKind: 'source-only', program_module: false,
	};
}

export function createScenarioTestSourceState(
	records: readonly LuaSourceRecord[],
): RuntimeSourceState {
	return createTestRuntimeSourceState(scenarioSourceRegistry('carts/nemesis_s', records));
}

/** The Studio side of a scenario fixture: its sources, an authoring machine and the state both start from. */
export function openScenarioAuthoring(media: ScenarioMediaFixture) {
	const sources = createLoadedTestRuntimeSourceState(media.tooling.system, media.tooling.cartridge);
	const authoring = new OffscreenMachine(media.systemRom, media.cartRom, PSX_MACHINE_SPEC, new TestInput());
	return { sources, models: new EditorTextModelService(), authoring, initial: captureRuntimeMachineState(authoring.runtime), installed: sources.currentBlua32Media };
}
