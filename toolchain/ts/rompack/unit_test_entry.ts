import { quoteLuaString } from '../lua/syntax/string_literal';
import type { GuestTestSuite } from './test_suite';

export const UNIT_TEST_ENTRY_MODULE_PATH = 'testlib/unit_entry';
export const UNIT_TEST_WAIT = 'while *command == 0 do end';

/** The cart owns the phase calls and their lifetimes. The runner selects a
 * case at entry and acknowledges each published reply through ordinary BSS. */
export function unitTestEntrySource(suite: GuestTestSuite): string {
	return `module<entry>
local execution<const> = require('testlib/execution')
local suite<const> = require(${quoteLuaString(suite.modulePath)})
bss selection: word
rodata cases: string[${suite.tests.length}] = { ${suite.tests.map(test => quoteLuaString(test.name)).join(', ')} }
bss command: word
local reply<const> = { false, false, false }
execution.reply = reply
local function publish(outcome, operation, payload)
	reply[1], reply[2], reply[3] = outcome, operation, payload
	*command = 0
	${UNIT_TEST_WAIT}
end
local function phase(name)
	while true do
		if *command == 2 then
			execution.cancel(name)
			publish('returned', nil, nil)
			return false
		end
		local outcome, operation, payload = execution.resume(name)
		publish(outcome, operation, payload)
		if outcome ~= 'yielded' then return outcome == 'returned' end
	end
end
execution.bind(suite, cases[*selection])
publish('returned', nil, nil)
${suite.setup ? "if phase('setup') then phase('body') end" : "phase('body')"}
${suite.teardown ? "phase('teardown')" : ''}
`;
}
