import assert from 'node:assert/strict';
import { test } from 'node:test';
import { f32BitsToNumber, numberToF32Bits } from '../../machine/ts/common/float32';
import { RunResult } from '../../machine/ts/machine/cpu/cpu';
import { CPU_CAUSE_CODE_INTEGER_DIVIDE_BY_ZERO } from '../../machine/ts/spec/blua32/cop0';
import { SYSTEM_EXECUTION_DOMAIN_MASK } from '../../machine/ts/spec/blua32/execution_domain';
import { ValueTag } from '../../machine/ts/spec/blua32/value_tag';
import { bootManagedTestSystem, linkManagedTestSystem } from '../helpers/managed_system';
import { captureCpuCheckpoint, restoreCpuCheckpoint, runCpuWithinBudget, runGuestToHalt } from '../helpers/cpu_execution';

const mailbox = 0x08020000;
const source = `
local unsigned<const> = require('kernel/word_unsigned')
local division<const> = require('kernel/word_arithmetic').internal
local entries<const> = require('bmsx/startup')
local protect<const> = blua32.code_function(entries.protected_call)
local io<const>: *u32 = ${mailbox}
local convert<const> = function() return unsigned.from_f32(io[1]) end
while true do
	halt_until_irq
	io[4] = 1
	if io[0] == 0 then io[3] = division.divide_word(io[1], io[2])
	elseif io[0] == 1 then io[3] = unsigned.modulus(io[1], io[2])
	elseif io[0] == 2 then io[3] = unsigned.to_f32(io[1])
	else
		local success<const>, value<const> = protect(convert)
		io[3], io[4], io[5] = success and value or 0, success and 1 or 0, blua32.tag(value)
	end
	io[6] = io[6] + 1
end`;

const boundaries = [0, 1, 2, 3, 7, 0x7f, 0x80, 0xff, 0x100, 0xffff, 0x10000,
	0x7fffff, 0x800000, 0xffffff, 0x1000000, 0x1000001, 0x7fffffff,
	0x80000000, 0x80000001, 0xffffff00, 0xffffff7f, 0xffffff80, 0xffffffff];
const fractions = [0, 0x80000000, 0x00000001, 0x80000001, 0x007fffff, 0x00800000,
	0x3f000000, 0x3f800000, 0x3f800001, 0x3fc00000, 0xbf800000, 0x4affffff,
	0x4b000000, 0x4b7fffff, 0x4b800000, 0x4effffff, 0x4f000000, 0x4f7fffff,
	0x4f800000, 0x4f800001, 0x7f7fffff, 0xff7fffff, 0x7f800000, 0xff800000,
	0x7fc00000, 0xffc00000, 0x7fa12345, 0xffa12345];

for (const optLevel of [0, 3] as const) test(`unsigned BIOS words preserve full precision, nearest-even conversion and fault boundaries (O${optLevel})`, () => {
	const linked = linkManagedTestSystem(source, optLevel);
	const machine = bootManagedTestSystem(linked);
	const { cpu, memory } = machine;
	runGuestToHalt(cpu, 2_000_000);
	const call = (operation: number, left: number, right = 0) => {
		memory.writeRamRecordWord(mailbox, operation);
		memory.writeRamRecordWord(mailbox + 4, left);
		memory.writeRamRecordWord(mailbox + 8, right);
		cpu.clearHaltUntilIrq();
		runGuestToHalt(cpu, 1_000_000);
		return [memory.readRamRecordWord(mailbox + 12), memory.readRamRecordWord(mailbox + 16),
			memory.readRamRecordWord(mailbox + 20)];
	};
	const pairs = boundaries.flatMap<[number, number]>(left => boundaries.filter(right => right !== 0).map(right => [left, right]));
	const convert = new Set(boundaries);
	let random = 0x12345678;
	for (let index = 0; index < 128; ++index) {
		random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
		const left = random;
		random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
		pairs.push([left, random || 1]);
		convert.add(left);
	}
	for (const [left, right] of pairs) {
		assert.deepEqual(call(0, left, right).slice(0, 2), [Number(BigInt(left) / BigInt(right)), 1], `quotient ${left}/${right}`);
		assert.deepEqual(call(1, left, right).slice(0, 2), [Number(BigInt(left) % BigInt(right)), 1], `remainder ${left}%${right}`);
	}
	// Probe below, at and above both even and odd rounding midpoints in every
	// exponent bin where a binary32 number cannot represent every integer.
	for (let exponent = 24; exponent <= 31; ++exponent) {
		const step = 2 ** (exponent - 23);
		for (let bin = 0; bin < 4; ++bin) for (const delta of [-1, 0, 1])
			convert.add(2 ** exponent + bin * step + step / 2 + delta);
	}
	for (const word of convert) assert.deepEqual(call(2, word).slice(0, 2), [numberToF32Bits(word), 1], `nearest-even ${word}`);
	for (const bits of fractions) {
		const value = f32BitsToNumber(bits);
		const valid = Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
		assert.deepEqual(call(3, bits), valid ? [value >>> 0, 1, ValueTag.Integer] : [0, 0, ValueTag.String],
			`checked unsigned conversion of 0x${bits.toString(16)}`);
	}
	// The public typed helpers use the same physical exception as ordinary
	// signed division. Restore the entire real machine between fatal probes.
	const completed = memory.readRamRecordWord(mailbox + 24);
	const checkpoint = captureCpuCheckpoint(cpu);
	for (const operation of [0, 1]) for (const left of [0, 1, 0x80000000, 0xffffffff]) {
		restoreCpuCheckpoint(cpu, checkpoint);
		memory.writeRamRecordWord(mailbox, operation);
		memory.writeRamRecordWord(mailbox + 4, left);
		memory.writeRamRecordWord(mailbox + 8, 0);
		cpu.setExecutionHook(() => cpu.fixedInterruptActive(), SYSTEM_EXECUTION_DOMAIN_MASK, 0);
		cpu.clearHaltUntilIrq();
		assert.equal(runCpuWithinBudget(cpu, 1_000_000), RunResult.ExecutionStopped);
		cpu.setExecutionHook(null, 0, 0);
		const state = cpu.captureRuntimeState();
		assert.equal(state.causeWord, CPU_CAUSE_CODE_INTEGER_DIVIDE_BY_ZERO);
		assert.equal(memory.readRamRecordWord(mailbox + 24), completed,
			'the fault does not reach the following source statement');
	}
});
