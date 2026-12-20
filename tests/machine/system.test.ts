import test from 'node:test';
import assert from 'node:assert/strict';
import { monitorOutcome, outcome, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// Contract 5, system controller: timer, frame timing and the supervisor fault report as
// a program sees them (docs/book1, "System control and timing"). A case is a system
// program and the values it returns. Every case runs at O0 and O3 on the TypeScript and on the C++ machine, and must agree.

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];

const check = (title: string, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(outcome(name, SETUP + source), { values }));
});

const SETUP = `local ack<const>: *word = 0x08000004
local mask<const>: *word = 0x08000008
local time_ms<const>: *word = 0x08010228
local frame_ms<const>: *word = 0x0801022c
local cycles_per_frame<const>: *word = 0x08010238
local control<const>: *word = 0x0801034c
local status<const>: *word = 0x08010350
local report<const>: *word = 0x0801042c
bss frames: word
function irq(flags)
	if (flags & 4) ~= 0 then *frames = *frames + 1 end
	*ack = flags
end
local function wait_frames(count)
	local target<const> = *frames + count
	*mask = 4
	while *frames < target do await interrupt end
end
`;

check('timing', [
	['the timer counts milliseconds: ten frames of 20.096 ms take 200 or 201', `wait_frames(1)
local start<const> = *time_ms
wait_frames(10)
local elapsed<const> = *time_ms - start
return elapsed >= 200 and elapsed <= 201`, [true]],
	['the frame period is given in milliseconds and in cycles', `local period<const> = *frame_ms
return (period >> 16) + (period & 0xffff) / 65536.0 > 20.09, period >> 16, *cycles_per_frame`, [true, 20, 680628]],
	['the timing registers are read-only', `bss faults: word
function exception()
	*faults = *faults + 1
	cop0.epc = cop0.epc + 4
end
local before<const> = *cycles_per_frame
*time_ms = 0
*frame_ms = 0
*cycles_per_frame = 0
return *faults, *cycles_per_frame == before`, [3, true]],
]);

check('diagnostic output and control', [
	['the print registers keep the value last written', `local print_char<const>: *word = 0x08010230
local print_flush<const>: *word = 0x08010234
*print_char = 0xe9
*print_flush = 7
return *print_char, *print_flush`, [0xe9, 7]],
	['CONTROL reads 0, and STATUS is 0 while no monitor is active', `*control = 0x10
return *control, *status`, [0, 0]],
]);

check('supervisor fault report', [
	['FAULT copies the CPU exception registers and FAULT_PUBLISH numbers the report', `bss area: word[2]
function exception()
	*control = 0x18
	cop0.epc = cop0.epc + 4
end
local before<const> = report[0]
local value = mem[area + 2]
return report[0] - before, report[1], report[2] ~= 0, report[3] - area, report[5], *status & 1`, [1, 0x10, true, 2, -1, 1]],
]);

test('the monitor request line', async t => {
	await t.test('a rising edge stops the program with an NMI; the next edge asks the supervisor to leave, and the program resumes', () =>
		assert.deepEqual(monitorOutcome('monitor request line', SETUP + `bss seen: word[4]
function exception()
	seen[0] = cop0.cause & 0x10000
	*control = 2
	seen[1] = *status
	while (*status & 2) == 0 do end
	seen[2] = *status
	seen[3] = seen[3] + 1
	*control = 4
end
while seen[3] == 0 do end
while *status ~= 0 do end
wait_frames(5)
return seen[0], seen[1], seen[2], seen[3], *status`, [0, 0, 1, 1, 0, 0, 1]), { values: [0x10000, 5, 7, 1, 0] }));
});

sameOnNativeMachine();
