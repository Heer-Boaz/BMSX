import { readStockClosureBinding } from '../../../toolchain/ts/firmware/stock_closure';
import { CLOSURE_CANONICAL } from '../../../toolchain/ts/firmware/stock_object_layout';
import { MANAGED_CART_LAUNCH } from '../../helpers/managed_cart_launch';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLE32 } from '../../../machine/ts/common/endian';
import { hashBytes } from '../../../machine/ts/common/hash';
import { CLOSURE_BINDING_FLAGS, CLOSURE_LATCHED_PROTOTYPE, closureRecordBytes } from '../../../toolchain/ts/firmware/stock_closure';
import { CpuRunKind, RunResult } from '../../../machine/ts/machine/cpu/cpu';
import { ValueTag, valueInteger, valuePayload } from '../../../machine/ts/machine/cpu/value';
import { Runtime } from '../../../machine/ts/machine/runtime/runtime';
import { captureRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state';
import { encodeRuntimeSaveState } from '../../../machine/ts/machine/runtime/save_state/codec';
import { executionDomainBit } from '../../../machine/ts/spec/blua32/execution_domain';
import {
	BLUA32_FUNCTION_ALIGNMENT, BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, BLUA32_FUNCTION_FLAGS_OFFSET,
	BLUA32_FUNCTION_MAX_STACK_OFFSET, BLUA32_FUNCTION_NUM_PARAMS_OFFSET, BLUA32_FUNCTION_RECORD_SIZE, BLUA32_FUNCTION_STATIC,
	BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET,
} from '../../../machine/ts/spec/blua32/image_format';
import { INSTRUCTION_BYTES, RegisterJumpMode } from '../../../machine/ts/spec/blua32/instruction_format';
import { BASE_CYCLES, OpCode } from '../../../machine/ts/spec/blua32/opcode';
import { CART_ROM_BASE, RAM_BASE, SYSTEM_ROM_BASE } from '../../../machine/ts/spec/bmsx/memory_map';
import { PSX_MACHINE_SPEC } from '../../../machine/ts/spec/bmsx/model';
import { compileLuaChunkToProgram, encodeCompiledProgramObject } from '../../../toolchain/ts/lua/compiler';
import { decodeBlua32InstructionAtPc } from '../../../toolchain/ts/rompack/blua32_instruction_decode';
import { linkCartBlua32Image } from '../../../toolchain/ts/rompack/blua32_linker';
import { writeTestBlua32Rom } from '../../helpers/blua32';
import { cartridgeSlots } from '../../helpers/cartridge';
import { parseLuaChunk } from '../../helpers/cpu_test_harness';
import { linkManagedTestSystem } from '../../helpers/managed_system';
import { nativeConformanceRunner } from '../../helpers/native_conformance.mjs';
import { GcPhase } from '../../helpers/native_heap/gc_heap';
import { nativeHeapReference } from '../../helpers/native_heap/reference';

const input = { sampleInputControllerSnapshot() {}, supervisorRequestLineHigh: () => false, applyInputControllerVibrationEffect() {} };
const source = `
bss prototype: word[256]
local function make()
	local alignment<const> = ${BLUA32_FUNCTION_ALIGNMENT - 1}
	return blua32.closure((&prototype[0] + alignment) & ~alignment)
end
local function payload(a, b, c, d, e, f, g) return a + g end
test_payload = payload
test_factory = make
local first = test_factory()
local second = test_factory()
local third = test_factory()
local fourth = test_factory()
return 10 * (first(7, 0, 0, 0, 0, 0, 701) + fourth(7, 0, 0, 0, 0, 0, 701)) +
	(first == second and 1 or 0) + (first ~= third and 2 or 0) + (third == fourth and 4 or 0)
`;
const boot = MANAGED_CART_LAUNCH;

const folder = mkdtempSync(join(tmpdir(), 'bmsx-mapped-captureless-'));
try {
	const native = nativeConformanceRunner('bmsx_machine_conformance_runner');
	for (const level of [0, 3] as const) for (const domain of ['system', 'cart'] as const) {
		const checkWeak = level === 3 && domain === 'system';
		const program = checkWeak ? `local heap<const> = require('kernel/gc_full')
` + source.replace('local first =', 'local function create_versions()\nlocal first =')
			.replace('return 10 *', 'local sum = 10 *') + `
return sum, third
end
fixture_versions = create_versions
local sum, third = fixture_versions()
halt_until_irq
heap.collect_full()
halt_until_irq
local fifth, sixth = test_factory(), test_factory()
return sum + (fifth == sixth and 8 or 0) + (third(7, 0, 0, 0, 0, 0, 701) == 708 and 16 or 0)
` : source;
		const linked = linkManagedTestSystem(domain === 'cart' ? boot : program, level);
		const bindPc = linked.biosImports.functions.find(symbol => symbol.path === 'kernel/function_binding')!.codeAddress;
		const card = domain === 'cart' ? (() => {
			const compiled = compileLuaChunkToProgram(parseLuaChunk(source), [], {
				entrySource: source, optLevel: level, biosFunctions: linked.biosImports.functions,
			});
			const object = encodeCompiledProgramObject(compiled);
			const executable = linkCartBlua32Image(linked.biosImports, object, compiled.metadata,
				CART_ROM_BASE + 0x100, PSX_MACHINE_SPEC.ramBytes);
			return { ...executable, object };
		})() : null;
		const image = (card ?? linked).layout, base = card ? CART_ROM_BASE : SYSTEM_ROM_BASE;
		const system = writeTestBlua32Rom(linked), cart = card === null ? null : writeTestBlua32Rom(card);
		const owning = cart ?? system;
		const symbols = (card ?? linked).symbols;
		const findFunction = (name: string) => image.functions[symbols.metadata.functionDisplayNames.indexOf(name)];
		const target = findFunction('payload'), factory = findFunction('make');
		assert.ok(target && factory, symbols.metadata.functionDisplayNames.slice(0, 16).join(', '));
		let issue = factory.codeAddress;
		for (;;) {
			const instruction = decodeBlua32InstructionAtPc(owning, base, issue);
			if (instruction.op === OpCode.JAL || instruction.op === OpCode.JREG && instruction.c === RegisterJumpMode.Link) break;
			issue = instruction.pc + INSTRUCTION_BYTES;
			assert.ok(issue < factory.codeAddress + factory.codeByteCount);
		}
		const alignment = BLUA32_FUNCTION_ALIGNMENT - 1;
		const storage = (card ?? linked).object.sections.bss.symbols.find(symbol => symbol.name.endsWith('/bss:prototype'))!;
		const storageAddress = image.header.bssAddress + storage.offset;
		const prototype = (storageAddress + alignment) & ~alignment;
		const decoded = decodeBlua32InstructionAtPc(owning, base, issue);
		const nextPc = decoded.pc + INSTRUCTION_BYTES;
		const codeExtent = target.codeByteCount;
		const firstCode = prototype + BLUA32_FUNCTION_RECORD_SIZE, secondCode = firstCode + codeExtent;
		assert.ok(codeExtent > 0 && secondCode + codeExtent <= storageAddress + storage.byteCount);
		for (const canonical of [false, true]) {
			const runtime = new Runtime({ systemRomBytes: system, cartridgeSlots: cartridgeSlots(cart), machineModel: PSX_MACHINE_SPEC }, input);
			runtime.boot();
			const { cpu, memory, scheduler } = runtime.machine;
			const slot = domain === 'cart' ? 0 : -1;
			const slice = (cycles: number) => scheduler.runCpuSlice(0, cycles, undefined, CpuRunKind.Scheduled);
			const atIssue = () => !cpu.fixedInterruptActive() && cpu.getFrameDepth() > 0 &&
				cpu.activeCartridgeSlot() === slot && cpu.readFramePc(cpu.getFrameDepth() - 1) === issue;
			// Cold image binding gets an ordinary budget. Stop before the
			// first binding instruction so the fixture can publish its record.
			cpu.setExecutionHook((_domain, pc) => pc === issue, executionDomainBit(slot), 0);
			let bootResult = RunResult.Yielded, remaining = 4_194_304;
			for (let pulse = 0; pulse < 256 && bootResult === RunResult.Yielded && remaining > 0; ++pulse) {
				bootResult = slice(remaining);
				remaining = cpu.instructionBudgetRemaining;
			}
			cpu.setExecutionHook(null, 0, 0);
			assert.equal(bootResult, RunResult.ExecutionStopped);
			assert.ok(atIssue());
			const flags = (target.flags & ~BLUA32_FUNCTION_STATIC) | (canonical ? BLUA32_FUNCTION_STATIC : 0);
			for (const [offset, value] of [
				[BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, firstCode], [BLUA32_FUNCTION_NUM_PARAMS_OFFSET, target.numParams],
				[BLUA32_FUNCTION_MAX_STACK_OFFSET, target.maxStack], [BLUA32_FUNCTION_FLAGS_OFFSET, flags],
				[BLUA32_FUNCTION_UPVALUE_TABLE_ADDRESS_OFFSET, 0xffffffff], [BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET, 0],
			]) memory.writeMappedWord(prototype + offset, value);
			for (let offset = 0; offset < codeExtent; offset += INSTRUCTION_BYTES) {
				const word = readLE32(owning, target.codeAddress - base + offset);
				memory.writeMappedWord(firstCode + offset, word);
				memory.writeMappedWord(secondCode + offset, word);
			}
			const stem = join(folder, `O${level}-${domain}-${canonical ? 'static' : 'dynamic'}`);
			const systemPath = stem + '.rom', seed = stem + '.seed', checkpoint = stem + '.checkpoint';
			const media = cart === null ? [] : [stem + '.cart'];
			writeFileSync(systemPath, system);
			if (cart !== null) writeFileSync(media[0], cart);
			writeFileSync(seed, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
			const commands: string[] = [], rows: string[] = [];
			const grant = (cycles: number) => {
				const result = slice(cycles), spent = cycles - cpu.instructionBudgetRemaining;
				commands.push(`E ${cycles}`);
				rows.push(`${result} ${spent} ${memory.ramBusEnd()} ${cpu.activeCartridgeSlot()}`);
				return spent;
			};
			const writeCodeAddress = (address: number) => {
				memory.writeMappedWord(prototype + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, address);
				commands.push(`O ${prototype + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET} ${address}`);
			};
			const faults = memory.readBusFaultSequence(), seen: number[] = [];
			let completedSamples = 0;
			const readWord = memory.readMappedBusU32LE.bind(memory);
			memory.readMappedBusU32LE = (...args) => {
				if (args[0] === prototype + BLUA32_FUNCTION_UPVALUE_COUNT_OFFSET) ++completedSamples;
				return readWord(...args);
			};
			let commandCut = 0, rowCut = 0;
			function reachHalt() {
				for (let n = 0; n < 8192 && !cpu.isHaltedUntilIrq(); ++n) grant(31);
				assert.ok(cpu.isHaltedUntilIrq());
			}
			function wake() {
				cpu.clearHaltUntilIrq();
				commands.push('h');
			}
			function finish() {
				for (let visit = seen.length; visit < (checkWeak ? 6 : 4); ++visit) {
					if (visit === 4) {
						reachHalt();
						assert.equal(nativeHeapReference(cpu).gc.closureRecordAddress(seen[0]), seen[0], 'first version was not freed prematurely');
						wake();
						reachHalt();
						assert.equal(nativeHeapReference(cpu).gc.phase(), GcPhase.Pause);
						assert.equal(nativeHeapReference(cpu).gc.closureRecordAddress(seen[0]), 0, 'the index did not root the former version');
						assert.equal(nativeHeapReference(cpu).gc.closureRecordAddress(seen[2]), seen[2], 'the strongly reachable other version survived');
						wake();
					}
					for (let n = 0; n < 8192 && !atIssue(); ++n) grant(1);
					assert.ok(atIssue());
					const code = visit < 2 || visit >= 4 ? firstCode : secondCode;
					writeCodeAddress(code);
					const previousBytes = nativeHeapReference(cpu).luaHeap.usedBytes(), owner = cpu.activeThread.address, depth = cpu.getFrameDepth();
					const frame = cpu.activeThread.currentFrame!;
					assert.equal(frame.registers.get(1), valueInteger(prototype));
					assert.equal(grant(1), BASE_CYCLES[decoded.op]);
					const miss = !canonical || (visit & 1) === 0;
					assert.equal(cpu.fixedInterruptActive(), false);
					assert.equal(frame.pc, bindPc);
					assert.equal(frame.registers.get(0), valueInteger(nextPc));
					if (visit === 0) {
						// Stop after the firmware's last record read, before the bind.
						for (let n = 0; completedSamples === 0 && n < 4096; ++n) grant(1);
						assert.equal(completedSamples, 1);
						assert.equal(cpu.fixedInterruptActive(), false);
						writeCodeAddress(0xffffffff);
						grant(1);
						writeFileSync(checkpoint, encodeRuntimeSaveState(captureRuntimeSaveState(runtime)));
						commandCut = commands.length; rowCut = rows.length;
					}
					for (let n = 0; n < 4096 && frame.pc !== nextPc; ++n) grant(1);
					assert.equal(cpu.fixedInterruptActive(), false);
					assert.equal(cpu.activeThread.address, owner);
					assert.equal(cpu.getFrameDepth(), depth);
					assert.equal(frame.pc, nextPc);
					assert.equal(nativeHeapReference(cpu).luaHeap.usedBytes(), previousBytes + (miss ? closureRecordBytes(0, true) : 0));
					const closure = valuePayload(frame.registers.get(0));
					assert.equal(memory.readRamRecordByte(closure + CLOSURE_BINDING_FLAGS), (domain === 'cart' ? 1 : 0)
						| CLOSURE_LATCHED_PROTOTYPE | (canonical ? CLOSURE_CANONICAL : 0));
					assert.equal(readStockClosureBinding(cpu.memory, closure).codeAddress, code);
					seen.push(closure);
				}
				assert.equal(seen[0] === seen[1], canonical);
				assert.notEqual(seen[0], seen[2]);
				assert.equal(seen[2] === seen[3], canonical);
				if (checkWeak) assert.equal(seen[4] === seen[5], canonical, 'a post-sweep miss installs a valid reusable identity');
				for (let n = 0; n < 4096 && cpu.getFrameDepth(); ++n) grant(127);
				const expected = 14_162 + (canonical ? 5 : 0) + (checkWeak ? 16 + (canonical ? 8 : 0) : 0);
				assert.deepEqual(runtime.readCompletionValues(), [valueInteger(expected)]);
				assert.equal(memory.readBusFaultSequence(), faults, 'the nonexistent descriptor is not read');
				commands.push('c'); rows.push(`1 ${ValueTag.Integer} ${expected}`);
				const first = memory.ramBusEnd() - RAM_BASE, end = memory.ramData().length;
				commands.push(`H ${first} ${end}`);
				rows.push(String(hashBytes(memory.ramData(), first, end - first)));
			}
			finish();
			for (const restored of [false, true]) {
				const trace = stem + (restored ? '.restore.trace' : '.trace');
				writeFileSync(trace, ['X', ...(restored ? commands.slice(commandCut) : commands)].join('\n'));
				const output = execFileSync(native, [systemPath, trace, restored ? checkpoint : seed, ...media], { encoding: 'utf8' }).trimEnd().split('\n');
				assert.deepEqual(output, restored ? rows.slice(rowCut) : rows, stem);
			}
			console.log(`MAPPED-CAPTURELESS:PASS O${level} ${domain} ${canonical ? 'canonical' : 'dynamic'} (ordinary ROM call, identity, cycles and portable restore)`);
		}
	}
	rmSync(folder, { recursive: true });
} catch (error) {
	console.error(`Evidence retained: ${folder}`);
	throw error;
}
