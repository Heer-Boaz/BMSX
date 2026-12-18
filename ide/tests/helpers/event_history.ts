import { captureInstalledLuaSources, createLuaSourceRegistry } from '../../runtime/source_registry';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { createBlua32SourceImage, createBlua32SystemSourceImage } from '../../runtime/sources';
import type { TestBlua32ImagePair } from '../../../tests/helpers/blua32';
import { createTestRuntimeSourceState, TEST_SYSTEM_CONTEXT_ID, TEST_CARTRIDGE_CONTEXT_ID } from '../../../tests/helpers/runtime_sources';
import { cartridgeCard } from '../../../tests/helpers/cartridge';

/** Actual runtime and compiler media; observers are explicitly owned by each test. */
export function eventHistoryRuntime(images: TestBlua32ImagePair) {
	const runtime = new Runtime({ systemRomBytes: images.systemRomBytes, cartridge: cartridgeCard(images.cartRomBytes), machineModel: PSX_MACHINE_SPEC }, {
		sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {},
	});
	const systemSources = createLuaSourceRegistry('', ''), cartSources = createLuaSourceRegistry('', '');
	const sources = createTestRuntimeSourceState(systemSources, cartSources, 0);
	sources.currentBlua32Media = { system: createBlua32SystemSourceImage(images.systemImage, images.systemSymbols, images.systemBiosImports, captureInstalledLuaSources(systemSources, images.systemSymbols!.metadata.compiledModulePaths), TEST_SYSTEM_CONTEXT_ID),
		cartridge: createBlua32SourceImage(images.cartImage, images.cartSymbols, captureInstalledLuaSources(cartSources, images.cartSymbols!.metadata.compiledModulePaths), TEST_CARTRIDGE_CONTEXT_ID) };
	runtime.machine.cpu.reset();
	return { runtime, sources, cpu: runtime.machine.cpu };
}
