import test from 'node:test';
import assert from 'node:assert/strict';
import { cartOutcome, outcome, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// Contract 2: interrupts and exceptions, as a program sees them (docs/book1, "CPU" and
// "IRQ"). A supervisor case is a system program with its own irq and exception
// functions; a user case is a cart. An exception handler continues after the
// instruction that faulted by moving EPC one instruction on. Every case runs at O0 and
// O3 on the TypeScript and on the C++ machine.

type Case = readonly [name: string, source: string, values: readonly ProgramValue[] | 'stops'];

const check = (title: string, run: typeof outcome, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => {
		const result = run(name, source);
		if (values === 'stops') assert.ok(!('values' in result) || result.values.length === 0, 'the program does not complete');
		else assert.deepEqual(result, { values });
	});
});

const FLAGS = '0x08000000', ACK = '0x08000004', MASK = '0x08000008', VBLANK = 4;
// Long enough to span several frames at every optimisation level.
const BUSY = 'local busy = 0 for i = 1, 400000 do busy = busy + 1 end';
const SKIP = 'cop0.epc = cop0.epc + 4';

check('interrupts in supervisor mode', outcome, [
	['an enabled interrupt enters irq with interrupts off, and the program continues afterwards', `bss seen: word[4]
function irq(flags)
	if (flags & ${VBLANK}) ~= 0 then
		seen[0] = seen[0] + 1 seen[1] = cop0.status seen[2] = cop0.cause seen[3] = cop0.epc
		mem[${ACK}] = ${VBLANK}
	end
end
local before = cop0.status
mem[${MASK}] = ${VBLANK}
while seen[0] < 3 do await interrupt end
return seen[0], before, seen[1], seen[2], seen[3] ~= 0, cop0.status`, [3, 1, 4, 0x400, true, 1]],
	['a masked request stays pending and is delivered when its mask bit is set', `bss count: word
function irq(flags) *count = *count + 1 mem[${ACK}] = flags end
mem[${MASK}] = 0
${BUSY}
local pending, before = mem[${FLAGS}] & ${VBLANK}, *count
mem[${MASK}] = ${VBLANK}
return pending, before, *count`, [VBLANK, 0, 1]],
	['with the interrupt enable off nothing is delivered until it is set again', `bss count: word
function irq(flags) *count = *count + 1 mem[${ACK}] = flags end
cop0.status = cop0.status & ~1
mem[${MASK}] = ${VBLANK}
${BUSY}
local during = *count
cop0.status = cop0.status | 1
return during, *count`, [0, 1]],
	['a request that is not acknowledged enters irq again', `bss count: word
function irq(flags) *count = *count + 1 if *count == 3 then mem[${ACK}] = flags mem[${MASK}] = 0 end end
mem[${MASK}] = ${VBLANK}
while *count < 3 do await interrupt end
return *count`, [3]],
	['await interrupt does not wait when an interrupt was accepted since the last wait', `bss count: word
function irq(flags) *count = *count + 1 mem[${ACK}] = flags end
mem[${MASK}] = ${VBLANK}
await interrupt
${BUSY}
local accepted = *count
await interrupt
return accepted >= 2, *count == accepted`, [true, true]],
]);

const RECORD = `bss seen: word[4]
function exception(err) seen[0] = cop0.cause seen[1] = cop0.lua_fault_reason seen[2] = seen[2] + 1 ${SKIP} end
`;

check('exceptions in supervisor mode', outcome, [
	['an error nothing catches enters exception with the error value, at the instruction that raised it', `order, got = '', nil
function exception(err) got = err order = order .. 'x' ${SKIP} end
order = order .. 'a'
error({ code = 7 })
order = order .. 'b'
return order, got.code`, ['axb', 7]],
	['a trap sets Cause and the fault reason', `${RECORD}local unset, n = nil, 5
local reasons = {}
unset() reasons[1] = seen[1]
local r = unset.x reasons[2] = seen[1]
unset.x = 1 reasons[3] = seen[1]
error('e', 0) reasons[4] = seen[1]
local t = {} t[unset] = 1 reasons[5] = seen[1]
return seen[0], seen[2], reasons[1], reasons[2], reasons[3], reasons[4], reasons[5]`, [0x34, 5, 1, 2, 3, 8, 4]],
	['a misaligned load or store raises an address error and sets BadAddress', `bss area: word[2]
bss seen: word[6]
function exception(err) local n = seen[0] seen[0] = n + 1 seen[1 + n * 2] = cop0.cause seen[2 + n * 2] = cop0.bad_address - area ${SKIP} end
local x = mem[area + 1]
mem16le[area + 3] = 5
return seen[0], seen[1], seen[2], seen[3], seen[4], mem[area]`, [2, 0x10, 1, 0x14, 3, 0]],
	['an access to an address nothing answers raises a bus error', `${RECORD}local x = mem[0x7ffffff0]
mem[0x7ffffff0] = 1
return seen[0], seen[2]`, [0x1c, 2]],
	['an exception inside the exception function enters it again; EPC is one register, so the outer one saves it', `bss depth: word[2]
function exception(err)
	local resume<const> = cop0.epc + 4
	depth[0] = depth[0] + 1
	if depth[0] == 1 then local unset local y = unset.x depth[1] = cop0.cause end
	cop0.epc = resume
end
local unset
local r = unset.x
return depth[0], depth[1]`, [2, 0x34]],
	['a protected call receives the error instead of the exception function', `${RECORD}local unset
local ok = pcall(function() return unset.x end)
return ok, seen[2]`, [false, 0]],
	['without an exception function the CPU stops', 'local unset local r = unset.x return 1', 'stops'],
]);

check('user mode', cartOutcome, [
	['a cart runs in user mode with interrupts on; its irq function runs in supervisor mode', `bss seen: word[3]
function irq(flags)
	if (flags & ${VBLANK}) ~= 0 then seen[0] = seen[0] + 1 seen[1] = cop0.status seen[2] = cop0.cause mem[${ACK}] = ${VBLANK} end
end
mem[${MASK}] = ${VBLANK}
while seen[0] < 2 do await interrupt end
return seen[0], seen[1], seen[2]`, [2, 0xc, 0x400]],
	['a cart cannot read or write CP0', 'local status = cop0.status return status', 'stops'],
]);

sameOnNativeMachine();
