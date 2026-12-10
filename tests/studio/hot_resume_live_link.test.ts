import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveLinkBases } from '../../ide/runtime/hot_resume';
import { applyHotResumeRelocation, buildHotResumeRelocation } from '../../ide/runtime/hot_resume_relocation';
import type { CPU } from '../../machine/ts/machine/cpu/cpu';
import { asClosure, valueInteger, valueNil, valueString } from '../../machine/ts/machine/cpu/value';
import { CART_ROM_BASE, RAM_BASE } from '../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../machine/ts/spec/bmsx/model';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../toolchain/ts/lua/compiler';
import { LuaCaptureLayout } from '../../toolchain/ts/lua/compiler/capture_layout';
import { LuaSourceCorrespondence } from '../../toolchain/ts/lua/semantic/source_correspondence';
import { linkSystemBlua32Image, type LinkedSystemBlua32Image } from '../../toolchain/ts/rompack/blua32_linker';
import { buildBlua32ExecutionRevision } from '../../toolchain/ts/rompack/blua32_revision';
import { createTestSystemCpu, writeTestBlua32Rom } from '../helpers/blua32';
import { materializeCpuCompletionValues, parseLuaChunk, runGuestToHalt } from '../helpers/cpu_test_harness';

const PATH = 'live_link.lua';

type Linked = { sources: ReadonlyMap<string, string>; linked: LinkedSystemBlua32Image; correspondence: LuaSourceCorrespondence };

// The boot image, or a revision linked against the running machine as Studio links it.
function link(source: string, previous?: Linked, live?: CPU): Linked {
	const sources = new Map([[PATH, source]]);
	const correspondence = new LuaSourceCorrespondence(previous ? previous.sources : new Map(), sources);
	const compiled = compileLuaChunkToProgram(parseLuaChunk(source, PATH), [], {
		entrySource: source, programDomain: 'system', optLevel: 3,
		captureLayout: previous ? new LuaCaptureLayout(previous.linked.symbols.metadata, correspondence) : undefined,
	});
	const linked = linkSystemBlua32Image(encodeCompiledProgramObject(compiled), compiled.metadata, PSX_MACHINE_SPEC.ramBytes, [],
		previous ? { image: previous.linked.layout, symbols: previous.linked.symbols, captureSources: correspondence } : undefined,
		live === undefined ? undefined : liveLinkBases(live).system);
	return { sources, linked, correspondence };
}

function boot(initial: Linked) {
	const machine = createTestSystemCpu({ romBytes: writeTestBlua32Rom(initial.linked) });
	runGuestToHalt(machine.cpu, 100_000);
	return machine;
}

function install({ cpu, memory, executionAddressSpace }: ReturnType<typeof boot>, previous: Linked, next: Linked): void {
	const revision = buildBlua32ExecutionRevision(previous.linked.layout, previous.linked.symbols, previous.sources,
		next.linked, next.sources, next.correspondence);
	const relocation = buildHotResumeRelocation(cpu,
		[{ previousImage: previous.linked.layout, nextImage: next.linked.layout, revision }, null], cpu.getFrameDepth());
	memory.installSystemRom(writeTestBlua32Rom(next.linked));
	cpu.replaceExecutionImages([executionAddressSpace.resolveSystemDomain()]);
	applyHotResumeRelocation(cpu, relocation);
}

function call(cpu: CPU, name: string) {
	cpu.beginCompletionCall(asClosure(cpu.getGlobalByKey(cpu.stringPool.intern(name))));
	runGuestToHalt(cpu, 100_000);
	return materializeCpuCompletionValues(cpu);
}

test('a revision literal equal to a live RAM String is that String and keeps it alive', () => {
	const before = "local parts = { 'live', '-text' }\nheld = parts[1] .. parts[2]\nfunction read() return 'other' end\nreturn 0";
	const initial = link(before);
	const machine = boot(initial), { cpu } = machine;
	const id = cpu.stringPool.find('live-text')!;
	assert.ok(id >= RAM_BASE && id < CART_ROM_BASE, 'the concatenation made a RAM String');
	const fresh = link(before.replace("return 'other'", "return 'live-text'"), initial, cpu);
	assert.deepEqual(fresh.linked.layout.ramStrings, [id], 'the image lists the RAM String it links');
	assert.equal([...fresh.linked.layout.strings.values()].includes('live-text'), false, 'and holds no record of that text');
	install(machine, initial, fresh);
	cpu.setGlobalByKey(cpu.stringPool.find('held')!, valueNil());
	cpu.gc.collect();
	assert.equal(cpu.stringPool.find('live-text'), id, 'the installed image keeps the String alive');
	assert.deepEqual(call(cpu, 'read'), [valueString(id)]);
});

test('a revision keeps a live global in its slot with its value and appends a new one', () => {
	const before = 'counter = 5\nfunction bump() counter = counter + 1; return counter end\nreturn 0';
	const initial = link(before);
	const machine = boot(initial), { cpu } = machine;
	assert.deepEqual(call(cpu, 'bump'), [valueInteger(6)]);
	const fresh = link(before.replace('counter = counter + 1; return counter',
		'counter = counter + 10; added = counter; return counter'), initial, cpu);
	assert.equal(fresh.linked.layout.header.globalNameCount, 1, 'only the new name is listed');
	assert.equal(fresh.linked.layout.globalNames.at(-1), 'added');
	assert.equal(fresh.linked.layout.globalNames.indexOf('counter'), initial.linked.layout.globalNames.indexOf('counter'));
	install(machine, initial, fresh);
	assert.deepEqual(call(cpu, 'bump'), [valueInteger(16)], 'the global kept its value');
	assert.equal(cpu.getGlobalByKey(cpu.stringPool.find('added')!), valueInteger(16));
});
