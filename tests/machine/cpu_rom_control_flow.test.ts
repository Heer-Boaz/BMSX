import assert from 'node:assert/strict';
import { test } from 'node:test';

import { writeLE32 } from '../../machine/ts/common/endian';
import { CpuExecutionBackend } from '../../machine/ts/machine/cpu/compiled_block';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { valueInteger, type Value } from '../../machine/ts/machine/cpu/value';
import { Bc } from '../../machine/ts/spec/blua32/bytecode';
import {
	BLUA32_FUNCTION_CODE_ADDRESS_OFFSET,
	BLUA32_FUNCTION_MAX_STACK_OFFSET,
} from '../../machine/ts/spec/blua32/image_format';
import { SYSTEM_EXECUTION_DOMAIN_ID } from '../../machine/ts/spec/blua32/execution_domain';
import { INSTRUCTION_BYTES } from '../../machine/ts/spec/blua32/instruction_format';
import { createTestSystemCpu, linkRawTestSystemBlua32, writeABC, writeAD, writeAJ } from '../helpers/blua32';
import { compiledEntryInImage } from '../helpers/cpu_execution';

function linkFunctions() {
	const text = new Uint8Array(5 * INSTRUCTION_BYTES);
	writeAD(text, 0, Bc.KSMI, 0, 1);
	writeAD(text, 1, Bc.RET, 0, 2);
	writeAD(text, 3, Bc.KSMI, 0, 2);
	writeAD(text, 4, Bc.RET, 0, 2);
	return linkRawTestSystemBlua32({ text, functions: [
		{ firstWord: 0, wordCount: 2, maxStack: 2 }, { firstWord: 3, wordCount: 2 },
	] });
}

test('ROM publication rejects a branch or skip leaving its function, a HALT tail, and overlapping functions', () => {
	const image = linkFunctions();
	const pc = image.image.header.textAddress / INSTRUCTION_BYTES;
	const [, sibling] = image.symbols.functionAddresses;
	const cases: [string, (rom: Uint8Array) => void][] = [
		['branch to sibling', rom => writeAJ(rom, pc + 1, Bc.JMP, 0, 1)],
		['skip over last instruction', rom => writeABC(rom, pc, Bc.EQVV, 0, 0, 1)],
		['HALT can resume', rom => writeAD(rom, pc + 1, Bc.HALT, 0, 0)],
		['partial overlap', rom => writeLE32(rom, sibling + BLUA32_FUNCTION_CODE_ADDRESS_OFFSET, image.image.header.textAddress + INSTRUCTION_BYTES)],
	];
	for (const [label, change] of cases) {
		const romBytes = image.romBytes.slice();
		change(romBytes);
		assert.throws(() => createTestSystemCpu({ romBytes }), undefined, label);
	}
});

for (const backend of [CpuExecutionBackend.Interpreter, CpuExecutionBackend.JavaScript]) {
	test(`same-layout ROM replacement republishes a retained activation (${backend})`, () => {
		const image = linkFunctions();
		const { cpu, memory, executionAddressSpace } = createTestSystemCpu(image, backend);
		const frame = cpu.rootThread.frameAtDepth(0);
		const oldImage = frame.executionImage;
		const address = frame.functionAddress, entry = frame.pc;
		for (let call = 0; call < 16; ++call) {
			cpu.beginCompletionCallInExecutionDomain(SYSTEM_EXECUTION_DOMAIN_ID, address);
			assert.equal(cpu.runUntilDepth(1, 200), RunResult.Halted);
		}
		if (backend === CpuExecutionBackend.JavaScript) assert.ok(compiledEntryInImage(oldImage, entry));

		const oldPc = frame.pc;
		const incompatible = image.romBytes.slice();
		writeLE32(incompatible, address + BLUA32_FUNCTION_MAX_STACK_OFFSET, 3);
		memory.installSystemRom(incompatible);
		assert.throws(() => cpu.runUntilDepth(0, 200));
		assert.throws(() => cpu.replaceExecutionImages([executionAddressSpace.resolveSystemDomain()]));
		assert.equal(cpu.readFramePc(0), oldPc);
		assert.equal(compiledEntryInImage(oldImage, entry), null);

		const replacement = image.romBytes.slice();
		writeAD(replacement, entry / INSTRUCTION_BYTES, Bc.KSMI, 0, 7);
		memory.installSystemRom(replacement);
		cpu.replaceExecutionImages([executionAddressSpace.resolveSystemDomain()]);
		assert.equal(cpu.runUntilDepth(0, 200), RunResult.Halted);
		const values: Value[] = [];
		cpu.readCompletionValues(values);
		assert.deepEqual(values, [valueInteger(7)]);
	});
}
