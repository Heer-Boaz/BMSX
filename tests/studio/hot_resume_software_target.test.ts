import assert from 'node:assert/strict';
import test from 'node:test';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueInteger, valuePayload } from '../../machine/ts/machine/cpu/value';
import { SYSTEM_EXECUTION_DOMAIN_ID, SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { applyHotResumeRelocation, buildHotResumeRelocation } from '../../ide/runtime/hot_resume_relocation';
import { verifyHotResumeBinding } from '../../ide/runtime/hot_resume_binding';
import { buildBlua32ExecutionRevision, relocatedContinuationPc } from '../../toolchain/ts/rompack/blua32_revision';
import { blua32SlotLiveAtPc, blua32SourceRangeAtPc } from '../../toolchain/ts/rompack/blua32_symbols';
import { writeTestBlua32Rom } from '../helpers/blua32';
import { runCpuWithinBudget, runGuestToHalt } from '../helpers/cpu_execution';
import { linkManagedTestSystem } from '../helpers/managed_system';
import { createTestRuntime } from '../helpers/runtime_sources';

test('Hot Resume updates a finite call target only where the compiler proves it is live', () => {
	const path = 'fixture/finite-pc';
	const main = `bss result_word: word
bss result_marker: word
bss alias_seed: word
bss selector: word
local targets<const> = require('${path}')
local marker<const> = *alias_seed
local value<const> = (targets.condition(*selector ~= 0) and targets.left or targets.right)((targets.argument(7)))
*result_word = value
*result_marker = marker`;
	const mix = Array.from({ length: 44 }, (_, i) => `x = (x + ${i + 1}) & 255`).join('\n');
	const rotate = 'x = (x + 71) & 255; x = (x + 185) & 255';
	const module = (grow: boolean) => `module<const>
bss observed: word
local condition<const> = function(flag)
	*observed = *observed + 1
	return flag
end
local left<const> = function(x)
	*observed = *observed + x
	${grow ? rotate : ''}
	return x - 1
end
local right<const> = function(x)
	*observed = *observed + x
	${grow ? '' : rotate}
	return x * 5
end
local argument<const> = function(x)
	${mix}
	return x
end
return { condition = condition, left = left, right = right, argument = argument }`;
	const old = linkManagedTestSystem(main, 3, [{ path, source: module(false) }]);
	const next = linkManagedTestSystem(main, 3, [{ path, source: module(true) }]);
	const previousImage = old.layout, nextImage = next.layout;
	const metadata = old.symbols.metadata;
	const entry = metadata.functionIds.indexOf('module:main/startup');
	const argument = metadata.functionIds.findIndex(id => id.endsWith('__argument'));
	const right = metadata.functionIds.findIndex(id => id.endsWith('__right'));
	const calls = metadata.softwareFramesByFunction[entry]!.calls;
	const branch = calls.find(call => call.targetFunctions.length === 2)!;
	const argumentCall = calls.find(call => call.targetFunctions.includes(argument))!;
	const entryPc = previousImage.functions[entry].codeAddress;
	const issuePc = entryPc + branch.wordOffset * INSTRUCTION_BYTES;
	const oldTarget = previousImage.functions[right].codeAddress;
	const newTarget = nextImage.functions[right].codeAddress;
	assert.notEqual(newTarget, oldTarget);
	for (const word of [argumentCall.wordOffset, argumentCall.continuationWordOffset, branch.wordOffset])
		assert.equal(blua32SlotLiveAtPc(branch.targetLiveWordRanges, entryPc, entryPc + word * INSTRUCTION_BYTES), true);
	assert.equal(blua32SlotLiveAtPc(branch.targetLiveWordRanges, entryPc, entryPc), false);
	assert.equal(blua32SlotLiveAtPc(branch.targetLiveWordRanges, entryPc, entryPc + branch.continuationWordOffset * INSTRUCTION_BYTES), false);

	const sources = (image: typeof old) => new Map(Array.from(image.diagnosticSources, ([path, item]) => [path, item.source]));
	const revision = buildBlua32ExecutionRevision(previousImage, old.symbols, sources(old), next, sources(next));
	for (const stop of [previousImage.functions[argument].codeAddress, issuePc]) {
		const runtime = createTestRuntime(writeTestBlua32Rom(old));
		runtime.boot();
		const { cpu, memory, executionAddressSpace } = runtime.machine;
		const stopAt = (pc: number) => {
			cpu.setExecutionHook((_domain, current) => current === pc, SYSTEM_EXECUTION_DOMAIN_MASK, SYSTEM_EXECUTION_DOMAIN_MASK);
			assert.equal(runCpuWithinBudget(cpu, 1_000_000), RunResult.ExecutionStopped);
			cpu.setExecutionHook(null, 0, 0);
		};
		// The managed startup initializes BSS before the inlined main body.
		const markerLine = main.split('\n').findIndex(line => line.startsWith('local marker')) + 2; // module<entry> prefix
		let markerPc = entryPc;
		for (; markerPc < issuePc; markerPc += INSTRUCTION_BYTES) {
			const range = blua32SourceRangeAtPc(old.symbols, previousImage.header.textAddress, markerPc);
			if (range?.path === 'main' && range.start.line === markerLine) break;
		}
		assert.ok(markerPc < issuePc);
		stopAt(markerPc);
		const thread = cpu.activeThread, frame = thread.currentFrame!, depth = cpu.getFrameDepth();
		const rootBase = frame.registerStackBase;
		const slot = rootBase + branch.baseDelta;
		const markerSlot = rootBase + metadata.localSlotsByFunction[entry].find(local => local.name === 'marker')!.registerIndex;
		const seed = metadata.staticScopes.declarations.find(declaration => declaration.name === 'alias_seed')!;
		memory.writeMappedU32LE(seed.address!, oldTarget);
		stopAt(stop);
		assert.equal(cpu.getFrameDepth(), depth);
		assert.equal(thread.currentFrame, frame);
		assert.equal(thread.stackRegisters.get(slot), valueInteger(oldTarget));
		assert.equal(thread.stackRegisters.get(markerSlot), valueInteger(oldTarget));
		assert.equal(verifyHotResumeBinding(cpu, SYSTEM_EXECUTION_DOMAIN_ID, previousImage, nextImage), false);
		const relocation = buildHotResumeRelocation(cpu, [{ previousImage, nextImage, revision }, null, null], depth);
		memory.installSystemRom(writeTestBlua32Rom(next));
		cpu.replaceExecutionImages([executionAddressSpace.resolveSystemDomain()]);
		applyHotResumeRelocation(cpu, relocation);
		assert.equal(thread.stackRegisters.get(slot), valueInteger(newTarget));
		assert.equal(thread.stackRegisters.get(markerSlot), valueInteger(oldTarget));
		assert.equal(cpu.getFrameDepth(), depth);
		runGuestToHalt(cpu, 1_000_000);
		assert.equal(memory.readMappedU32LE(old.symbols.metadata.staticScopes.declarations.find(d => d.name === 'result_word')!.address!), ((7 + (44 * 45) / 2) & 255) * 5);
		assert.equal(memory.readMappedU32LE(old.symbols.metadata.staticScopes.declarations.find(d => d.name === 'result_marker')!.address!), oldTarget);
	}
});

test('Hot Resume preserves a register-resident lexical environment in a software call', () => {
	const mix = Array.from({ length: 40 }, (_, i) => `x = (x + ${i + 1}) & 255`).join('\n');
	const source = (fresh: boolean) => `bss result_word: word
bss result_marker: word
bss observed: word
local anchor<const> = { score = 77 }
local function earlier(x)
	*observed = x
	${fresh ? '*observed = x + 1' : ''}
	return x
end
local function leaf(x)
	${mix}
	return x + ${fresh ? 9 : 7}, anchor
end
local x, object = leaf(earlier(6))
*result_word = x
*result_marker = object.score
`;
	const old = linkManagedTestSystem(source(false), 3);
	const next = linkManagedTestSystem(source(true), 3);
	const previousImage = old.layout, nextImage = next.layout;

	const leafId = 'module:main/entry/local:leaf';
	const leaf = old.symbols.metadata.functionIds.indexOf(leafId);
	const nextLeaf = next.symbols.metadata.functionIds.indexOf(leafId);
	assert.equal(old.symbols.metadata.softwareFramesByFunction[leaf]?.entry, true);
	assert.equal(next.symbols.metadata.softwareFramesByFunction[nextLeaf]?.entry, true);
	const oldPc = previousImage.functions[leaf].codeAddress;
	const newPc = nextImage.functions[nextLeaf].codeAddress;
	assert.notEqual(oldPc, newPc);
	const runtime = createTestRuntime(writeTestBlua32Rom(old));
	runtime.boot();
	const { cpu, memory, executionAddressSpace } = runtime.machine;
	cpu.setExecutionHook((_domain, pc) => pc === oldPc, SYSTEM_EXECUTION_DOMAIN_MASK, SYSTEM_EXECUTION_DOMAIN_MASK);
	assert.equal(runCpuWithinBudget(cpu, 1_000_000), RunResult.ExecutionStopped);
	cpu.setExecutionHook(null, 0, 0);
	const depth = cpu.getFrameDepth(), frame = cpu.activeThread.currentFrame!;
	const capture = old.symbols.metadata.localSlotsByFunction[leaf].find(local => local.name === 'anchor')!;
	const saved = frame.registers.get(capture.registerIndex);
	const sources = (image: typeof old) => new Map(Array.from(image.diagnosticSources, ([path, item]) => [path, item.source]));
	const revision = buildBlua32ExecutionRevision(previousImage, old.symbols, sources(old), next, sources(next));
	const relocation = buildHotResumeRelocation(cpu, [{ previousImage, nextImage, revision }, null, null], depth);
	memory.installSystemRom(writeTestBlua32Rom(next));
	cpu.replaceExecutionImages([executionAddressSpace.resolveSystemDomain()]);
	applyHotResumeRelocation(cpu, relocation);
	assert.equal(cpu.getFrameDepth(), depth);
	assert.equal(cpu.activeThread.currentFrame, frame);
	assert.equal(frame.pc, newPc);
	assert.equal(frame.registers.get(capture.registerIndex), saved);
	runGuestToHalt(cpu, 1_000_000);
	assert.equal(memory.readMappedU32LE(old.symbols.metadata.staticScopes.declarations.find(d => d.name === 'result_word')!.address!), ((6 + (40 * 41) / 2) & 255) + 9);
	assert.equal(memory.readMappedU32LE(old.symbols.metadata.staticScopes.declarations.find(d => d.name === 'result_marker')!.address!), 77);
});

test('Hot Resume follows the actual return link after a cross-body tail transfer', () => {
	const source = (fresh: boolean) => `bss result_word: word
bss marker: word
local right
local function left(n, x)
	if n == 0 then
		*marker = x
		${fresh ? '*marker = x + 1' : ''}
		return x + 1
	end
	return right(n - 1, x + 1)
end
right = function(n, x)
	if n == 0 then return x + 10 end
	return left(n - 1, x + 1)
end
*result_word = left(3, 40)
`;
	const old = linkManagedTestSystem(source(false), 3);
	const next = linkManagedTestSystem(source(true), 3);
	const previousImage = old.layout, nextImage = next.layout;
	const { functionIds, softwareFramesByFunction } = old.symbols.metadata;
	const main = functionIds.indexOf('module:main/startup');
	const left = functionIds.indexOf('module:main/entry/local:left');
	const right = functionIds.indexOf('module:main/entry/assign:right');
	const nextRight = next.symbols.metadata.functionIds.indexOf(functionIds[right]);
	const call = softwareFramesByFunction[main]!.calls.find(c => c.targetFunctions.includes(left))!;
	assert.deepEqual(call.targetFunctions, [left], 'the original call never presented the sibling as a callable target');
	assert.equal(softwareFramesByFunction[left]!.tailJumps[0].targetFunction, right);
	const oldPc = previousImage.functions[right].codeAddress;
	const newPc = nextImage.functions[nextRight].codeAddress;
	assert.notEqual(oldPc, newPc);
	const runtime = createTestRuntime(writeTestBlua32Rom(old));
	runtime.boot();
	const { cpu, memory, executionAddressSpace } = runtime.machine;
	cpu.setExecutionHook((_domain, pc) => pc === oldPc, SYSTEM_EXECUTION_DOMAIN_MASK, SYSTEM_EXECUTION_DOMAIN_MASK);
	assert.equal(runCpuWithinBudget(cpu, 1_000_000), RunResult.ExecutionStopped);
	cpu.setExecutionHook(null, 0, 0);
	const depth = cpu.getFrameDepth(), frame = cpu.activeThread.currentFrame!;
	const oldLink = valuePayload(frame.registers.get(0));
	assert.equal(oldLink, previousImage.functions[main].codeAddress + call.continuationWordOffset * INSTRUCTION_BYTES);
	const sources = (image: typeof old) => new Map(Array.from(image.diagnosticSources, ([path, item]) => [path, item.source]));
	const revision = buildBlua32ExecutionRevision(previousImage, old.symbols, sources(old), next, sources(next));
	const newLink = relocatedContinuationPc(revision, previousImage, oldLink);
	assert.notEqual(oldLink, newLink);
	const relocation = buildHotResumeRelocation(cpu, [{ previousImage, nextImage, revision }, null, null], depth);
	memory.installSystemRom(writeTestBlua32Rom(next));
	cpu.replaceExecutionImages([executionAddressSpace.resolveSystemDomain()]);
	applyHotResumeRelocation(cpu, relocation);
	assert.equal(cpu.getFrameDepth(), depth);
	assert.equal(cpu.activeThread.currentFrame, frame);
	assert.equal(frame.pc, newPc);
	assert.equal(frame.registers.get(0), valueInteger(newLink));
	runGuestToHalt(cpu, 1_000_000);
	assert.equal(memory.readMappedU32LE(old.symbols.metadata.staticScopes.declarations.find(d => d.name === 'result_word')!.address!), 53);
});
