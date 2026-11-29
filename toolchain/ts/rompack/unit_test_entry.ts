import { quoteLuaByteString, quoteLuaString } from '../lua/syntax/string_literal';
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
rodata cases: string[${suite.tests.length}] = { ${suite.tests.map(test => quoteLuaByteString(test.name)).join(', ')} }
bss command: word
local function publish()
	*command = 0
	${UNIT_TEST_WAIT}
end
local function phase(name)
	while true do
		if *command == 2 then
			execution.cancel(name)
			execution.reply[1] = 'returned'
			publish()
			return false
		end
		local outcome = execution.advance(name)
		publish()
		if outcome ~= 'yielded' then return outcome == 'returned' end
	end
end
execution.bind(suite, cases[*selection])
execution.reply[1] = 'returned'
publish()
${suite.setup ? "if phase('setup') then phase('body') end" : "phase('body')"}
${suite.teardown ? "phase('teardown')" : ''}
`;
}
