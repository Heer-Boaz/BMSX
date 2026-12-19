import { valueInteger } from '../../machine/ts/machine/cpu/values/value';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseCartHeader } from '../../machine/ts/rompack/format';
import { linkAssetRom, writeAssetRom } from '../../cartlib/tests/helpers/asset_rom';
import { loadRomAssetList } from '../../cartlib/tools/loader';
import { SYSTEM_BLUA32_IMAGE_LIMIT } from '../../toolchain/ts/rompack/system';
import { SYSTEM_BLUA32_IMAGE_OFFSET } from '../../machine/ts/spec/bmsx/memory_map';
import { createTestSystemCpu } from '../../tests/helpers/blua32';
import { materializeCpuCompletionValues, runGuestToHalt } from '../../tests/helpers/cpu_test_harness';
import { afterTest } from '../../tests/helpers/test_cleanup';

const RAM_BYTES = 0x00400000;
const source = `module<entry>
local assets<const> = require('data')
local p: *word = assets.bin_probe
return *p, assets.bin_probe + assets.bin_probe_len - 4`;
const probe = { type: 'bin' as const, resid: 'probe', buffer: Buffer.from([0x78, 0x56, 0x34, 0x12]) };

for (const optLevel of [3] as const) for (const debug of [false, true])
	test(`compact system ROM executes final asset-address relocations (${debug ? 'debug' : 'release'} O${optLevel})`, async t => {
		const directory = await mkdtemp(join(tmpdir(), 'bmsx-compact-system-'));
		afterTest(t, () => rm(directory, { recursive: true, force: true }));
		const built = linkAssetRom([probe, { type: 'lua', resid: 'entry', program_module: true,
			source_path: 'entry.lua', buffer: Buffer.from(source) }], { domain: 'system',
			generatedLuaModules: [], publicModules: [], ramByteCount: RAM_BYTES, optLevel, debug });
		const { index: indexBytes, resources } = await writeAssetRom('system', built, { debug, outputDirectory: directory });
		const bytes = new Uint8Array(await readFile(join(directory, `system${debug ? '.debug' : ''}.rom`)));
		const header = parseCartHeader(bytes), index = await loadRomAssetList(bytes, 'system', indexBytes, resources);
		const payload = index.entries.find(entry => entry.resid === probe.resid)!;
		assert.equal(header.blua32ImageOffset, SYSTEM_BLUA32_IMAGE_OFFSET);
		assert.ok(payload.start! >= header.blua32ImageOffset && payload.end! <= header.blua32ImageOffset + header.blua32ImageByteCount);
		assert.deepEqual(bytes.subarray(payload.start, payload.end), new Uint8Array(probe.buffer));
		assert.ok(bytes.byteLength < SYSTEM_BLUA32_IMAGE_LIMIT, 'the program budget is not serialized as zero padding');
		const { cpu } = createTestSystemCpu({ romBytes: bytes });
		runGuestToHalt(cpu, 100_000);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(0x12345678), valueInteger(payload.start)]);
	});
