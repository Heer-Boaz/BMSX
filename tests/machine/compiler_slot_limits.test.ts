import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { asClosure, valueInteger } from '../../machine/ts/machine/cpu/value';
import { BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET, BLUA32_UPVALUE_RECORD_SIZE, blua32SlotLimitRecordBytes } from '../../machine/ts/spec/blua32/image_format';
import { OpCode } from '../../machine/ts/spec/blua32/opcode';
import { INSTRUCTION_BYTES, instructionOpcode, readInstructionWord } from '../../machine/ts/spec/blua32/instruction_format';
import { compileLuaSource, materializeCpuCompletionValues, runCompletionClosure } from '../helpers/cpu_test_harness';
import { linkTestSystemBlua32, runCompiledTestSystem } from '../helpers/blua32';

const source = readFileSync('tests/benchmarks/luajit_compare/fixtures/open_slot.lua', 'utf8');

test('branch and return limits keep an escaped open cell, including on the cold arm', () => {
	for (const opt of [0, 3] as const) {
		const compiled = compileLuaSource(source, 'open_slot.lua', opt);
		const index = compiled.metadata.protoDisplayNames.indexOf('stepper');
		const child = compiled.metadata.protoDisplayNames.indexOf('state.read');
		const captured = compiled.program.protos[child].upvalueDescs[0];
		assert.ok(captured.inStack);
		const proto = compiled.program.protos[index], limits = proto.slotLimits!;
		const { image, symbols } = linkTestSystemBlua32(compiled);
		const fn = image.functions.find(f => f.address === symbols.functionAddresses[index])!;
		const view = new DataView(image.bytes.buffer, image.bytes.byteOffset, image.bytes.byteLength);
		const data = fn.upvalueTableAddress - image.address + fn.upvalues.length * BLUA32_UPVALUE_RECORD_SIZE;
		assert.equal(view.getUint32(fn.address - image.address + BLUA32_FUNCTION_SLOT_LIMIT_COUNT_OFFSET, true), limits.length);
		assert.equal(blua32SlotLimitRecordBytes(proto.codeLen, proto.maxStack), 4);
		let previous = -1, clippedLoop = false, call = false;
		for (const [i, { wordOffset, liveSlots }] of limits.entries()) {
			assert.ok(wordOffset > previous && liveSlots > captured.index);
			previous = wordOffset;
			const packed = view.getUint32(data + 4 * i, true);
			assert.deepEqual([packed >>> 16, packed & 0xffff], [wordOffset, liveSlots]);
			const word = proto.entryPC / INSTRUCTION_BYTES + wordOffset;
			const head = instructionOpcode(readInstructionWord(compiled.program.code, word));
			const op = head === OpCode.WIDE ? instructionOpcode(readInstructionWord(compiled.program.code, word + 1)) : head;
			if (op === OpCode.JMP && liveSlots === captured.index + 1) clippedLoop = true;
			if (op === OpCode.CALL) call = true;
		}
		assert.ok(clippedLoop && call);
		const cpu = runCompiledTestSystem(compiled, 100000);
		runCompletionClosure(cpu, asClosure(materializeCpuCompletionValues(cpu)[0], cpu.gc), []);
		assert.deepEqual(materializeCpuCompletionValues(cpu), [valueInteger(21201)]);
	}
});
