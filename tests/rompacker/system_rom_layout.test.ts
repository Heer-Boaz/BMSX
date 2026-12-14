import { encodeCollisionShapeVariants } from '../../toolchain/ts/rompack/collision_shape_codec';
import { valueInteger } from '../../machine/ts/machine/cpu/values/value';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseCartHeader } from '../../machine/ts/rompack/format';
import { buildRomBlua32Tail, finalizeRompack } from '../../scripts/rompacker/rombuilder';
import { alignRomAssetOffset } from '../../toolchain/ts/rompack/asset_layout';
import { loadRomAssetList } from '../../toolchain/ts/rompack/loader';
import { loadRomToolingMedia } from '../../toolchain/ts/rompack/media';
import { SYSTEM_BLUA32_IMAGE_LIMIT } from '../../toolchain/ts/rompack/system';
import { SYSTEM_BLUA32_IMAGE_OFFSET } from '../../machine/ts/spec/bmsx/memory_map';
import { buildBlua32Media, layoutBlua32MediaInstallation } from '../../ide/runtime/lua_pipeline';
import { registerLuaSourceRecord } from '../../ide/runtime/source_registry';
import { createTestSystemCpu } from '../helpers/blua32';
import { createLoadedTestRuntimeSourceState } from '../helpers/runtime_sources';
import { buildScenarioMediaFixture } from '../helpers/scenario_media';
import { materializeCpuCompletionValues, runGuestToHalt } from '../helpers/cpu_test_harness';
import { afterTest } from '../helpers/test_cleanup';

const RAM_BYTES = 0x00400000;
const source = `module<entry>
local assets<const> = require('bmsx/system_assets')
local p: *word = assets.bin_probe_addr
return *p, assets.bin_probe_addr + assets.bin_probe_len - 4`;
const probe = { type: 'bin' as const, resid: 'probe', buffer: Buffer.from([0x78, 0x56, 0x34, 0x12]) };

for (const optLevel of [3] as const) for (const debug of [false, true])
	test(`compact system ROM executes final asset-address relocations (${debug ? 'debug' : 'release'} O${optLevel})`, async t => {
		const directory = await mkdtemp(join(tmpdir(), 'bmsx-compact-system-'));
		afterTest(t, () => rm(directory, { recursive: true, force: true }));
		const box = { bounds: { left: 0, top: 0, right: 5, bottom: 3 } };
		const sprite = { type: 'image' as const, resid: 'tile-high',
			imgmeta: { width: 5, height: 3, texture_u: 221, texture_v: 40, gx_source_x: 989, gx_source_y: 1000 },
			collision_bin_buffer: encodeCollisionShapeVariants({ original: box, fliph: box, flipv: box, fliphv: box }) };
		const entry = source.replace('return *p,', 'local image<const>: *word = assets.image_tile_high_addr\nreturn image[6], image[7], image[4], assets.image_geometry_bytes, *p,');
		const built = buildRomBlua32Tail([probe, sprite, { type: 'lua', resid: 'entry', program_module: true,
			source_path: 'entry.lua', buffer: Buffer.from(entry) }], { domain: 'system',
			generatedLuaModules: [], publicModules: [], ramByteCount: RAM_BYTES, optLevel,
			includeSources: debug, includeSymbols: debug, includeDiagnostics: debug });
		await finalizeRompack('system', { debug, blua32: built, outputDirectory: directory });
		const bytes = new Uint8Array(await readFile(join(directory, `system${debug ? '.debug' : ''}.rom`)));
		const header = parseCartHeader(bytes), index = await loadRomAssetList(bytes, 'system');
		const payload = index.entries.find(entry => entry.resid === probe.resid)!;
		assert.equal(header.blua32ImageOffset, SYSTEM_BLUA32_IMAGE_OFFSET);
		assert.equal(payload.start, alignRomAssetOffset(header.blua32ImageOffset + header.blua32ImageByteCount));
		assert.deepEqual(bytes.subarray(payload.start, payload.end), new Uint8Array(probe.buffer));
		assert.ok(bytes.byteLength < SYSTEM_BLUA32_IMAGE_LIMIT, 'the program budget is not serialized as zero padding');
		const { cpu } = createTestSystemCpu({ romBytes: bytes });
		runGuestToHalt(cpu, 100_000);
		const tile = index.entries.find(item => item.resid === sprite.resid)!;
		// In particular, never round the low UV through a decimal Float literal.
		assert.deepEqual(materializeCpuCompletionValues(cpu), [
			valueInteger(0xe8e1e8dd), valueInteger(0xeae1eadd), valueInteger(tile.collision_bin_start!), valueInteger(64),
			valueInteger(0x12345678), valueInteger(payload.start),
		]);
	});

test('system source rebuild relocates asset references after code growth without moving BIOS import slots', async t => {
	const directory = await mkdtemp(join(tmpdir(), 'bmsx-compact-system-relink-'));
	afterTest(t, () => rm(directory, { recursive: true, force: true }));
	const fixture = await buildScenarioMediaFixture(directory, [], { systemSource: source, systemModules: [],
		cartSource: 'module<entry>\nreturn true', systemAssets: [probe], systemOptLevel: 0 });
	const loaded = await loadRomToolingMedia(fixture.systemRom, fixture.cartRom);
	const sources = createLoadedTestRuntimeSourceState(loaded.system, loaded.cartridge);
	afterTest(t, () => sources.catalog.dispose());
	const registry = sources.catalog.getContext(sources.systemContextId).luaSources;
	const original = registry.module2lua.entry;
	const changed = source.replace('return *p,', `local function grow(n)\n${'n = n + 1\n'.repeat(128)}return n end\nreturn grow(*p),`);
	registerLuaSourceRecord(registry, { ...original, src: changed });
	const rebuilt = buildBlua32Media(sources, RAM_BYTES, { system: 'workspace', cartridge: null });
	const installation = layoutBlua32MediaInstallation(sources, rebuilt), bytes = installation.systemLayer!.bytes;
	const before = parseCartHeader(fixture.systemRom), after = parseCartHeader(bytes);
	const oldPayload = loaded.system.index.entries.find(entry => entry.resid === probe.resid)!;
	const payload = installation.systemLayer!.index.entries.find(entry => entry.resid === probe.resid)!;
	assert.equal(after.blua32ImageOffset, before.blua32ImageOffset);
	assert.ok(after.blua32ImageByteCount > before.blua32ImageByteCount);
	assert.ok(payload.start! > oldPayload.start!);
	const { cpu } = createTestSystemCpu({ romBytes: bytes });
	runGuestToHalt(cpu, 100_000);
	assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(0x12345678 + 128), valueInteger(payload.start)]);
});
