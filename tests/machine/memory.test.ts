import test from 'node:test';
import assert from 'node:assert/strict';
import { cartOutcome, outcome, sameOnNativeMachine } from '../helpers/machine_program';
import type { ProgramValue } from '../../toolchain/corpus';

// Contract 3: memory as a program sees it. Allocation keeps working while a program
// drops what it made, what it still holds stays intact, and memory that is really
// full gives an error the program can catch. A program cannot ask for a collection;
// each case allocates enough for many of them. Every case runs at O0 and O3 on the TypeScript and on the C++ machine.

type Case = readonly [name: string, source: string, values: readonly ProgramValue[]];

const check = (title: string, run: typeof outcome, cases: readonly Case[]) => test(title, async t => {
	for (const [name, source, values] of cases) await t.test(name, () => assert.deepEqual(run(name, source), { values }));
});

// Many times the size of RAM, in tables and strings that are dropped at once.
const CHURN = `local function churn(rounds)
	local keep
	for round = 1, rounds do keep = { round, 'text' .. round, { round } } end
	return keep[1]
end
`;

check('allocation and collection', outcome, [
	['dropped tables and strings are reclaimed', `${CHURN}return churn(120000)`, [120000]],
	['what the program still holds stays intact: tables, strings, closures and their variables', `${CHURN}local head, names, counters = nil, {}, {}
for index = 1, 2000 do
	head = { value = index, next = head }
	names[index] = 'name' .. index
	local count = index
	counters[index] = function() count = count + 1 return count end
end
churn(60000)
local sum, node = 0, head
while node do sum = sum + node.value node = node.next end
return sum, names[1], names[2000], #names[1234], counters[7](), counters[7](), counters[2000]()`, [2001000, 'name1', 'name2000', 8, 8, 9, 2001]],
	['a table that grows and shrinks keeps its contents', `${CHURN}local t = {}
for index = 1, 20000 do t[index] = index t['k' .. index] = -index end
for index = 1, 20000, 2 do t[index] = nil t['k' .. index] = nil end
churn(40000)
local sum, count = 0, 0
for key, value in next, t do count = count + 1 if type(key) == 'number' then sum = sum + value end end
return count, sum, t[2], t.k20000, t[1], t.k1`, [20000, 100010000, 2, -20000, null, null]],
	['a weak table lets go of entries nothing else holds', `${CHURN}local by_key, by_value = setmetatable({}, { __mode = 'k' }), setmetatable({}, { __mode = 'v' })
local held = {}
by_key[held] = 'held' by_value.held = held
by_key[{}] = 'dropped' by_value.dropped = {}
local function entries(t) local n = 0 for _ in next, t do n = n + 1 end return n end
local rounds = 0
while (entries(by_key) > 1 or entries(by_value) > 1) and rounds < 50 do churn(20000) rounds = rounds + 1 end
return entries(by_key), entries(by_value), by_key[held], by_value.held == held`, [1, 1, 'held', true]],
]);

check('exhausted memory', outcome, [
	['filling memory is an error the program catches, and after dropping the data it can allocate again', `${CHURN}local hoard = {}
local ok = pcall(function() while true do hoard[#hoard + 1] = { #hoard, {}, {} } end end)
local filled = #hoard > 1000
local last = hoard[#hoard][1] == #hoard - 1
hoard = nil
return ok, filled, last, churn(60000)`, [false, true, true, 60000]],
	['one request that is larger than memory is an error too', `local big = 'x'
local ok = pcall(function() while true do big = big .. big end end)
return ok, #big > 1000, #('a' .. 'b')`, [false, true, 2]],
	['without a protected call the CPU reports out of memory to the exception function', `reason = 0
function exception(err) reason = cop0.lua_fault_reason hoard = nil cop0.epc = cop0.epc + 4 end
hoard = {}
while reason == 0 do hoard[#hoard + 1] = {} end
return reason`, [9]],
]);

check('coroutines', cartOutcome, [
	['a suspended coroutine keeps its stack; one that is dropped is reclaimed', `local kept = coroutine.create(function(start) local total = { start } while true do total[1] = total[1] + coroutine.yield(total[1]) end end)
coroutine.resume(kept, 1)
for round = 1, 15000 do
	local dropped = coroutine.create(function() local filler = { round, {}, 'text' .. round } coroutine.yield(filler) end)
	coroutine.resume(dropped)
end
return select(2, coroutine.resume(kept, 41))`, [42]],
]);

sameOnNativeMachine();
