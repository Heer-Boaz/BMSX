import { quoteLuaByteString, quoteLuaString } from '../lua/syntax/string_literal';
import type { GuestTestSuite } from './test_suite';

export const INTEGRATION_TEST_DRIVER = 'testlib/integration_driver';
export const INTEGRATION_TEST_WAIT = 'while *command == 0 do end';
export const enum FixtureCommand { Idle, Bind, Setup, Body, Teardown, CancelSetup, CancelBody, CancelTeardown, Play }

/** Compiled only into derived integration cartridges. A phase may yield several
 * times at the same game statement; Play alone returns to the interrupted code. */
export function integrationTestDriverSource(suite: GuestTestSuite): string {
	return `local execution<const> = require('testlib/execution')
local suite<const> = require(${quoteLuaString(suite.modulePath)})
rodata cases: string[${suite.tests.length}] = { ${suite.tests.map(test => quoteLuaByteString(test.name)).join(', ')} }
bss command: word
bss selection: word
bss argument: word
bss argument_kind: word
bss active: word
return function()
	-- IRQ callbacks also contain statement probes. They must finish before the
	-- interrupted driver consumes Play and resumes its original game statement.
	if *active ~= 0 then return end
	*active = 1
	local cmd = *command
	if cmd == 0 then *active = 0 return end
	while cmd ~= ${FixtureCommand.Play} do
		*command = 0
		if cmd == ${FixtureCommand.Bind} then
			local selected = *selection
			if selected < 0 then execution.bind(suite, nil) else execution.bind(suite, cases[selected]) end
			execution.reply[1] = 'returned'
		else
			local phase = 'body'
			if cmd == ${FixtureCommand.Setup} or cmd == ${FixtureCommand.CancelSetup} then phase = 'setup'
			elseif cmd == ${FixtureCommand.Teardown} or cmd == ${FixtureCommand.CancelTeardown} then phase = 'teardown' end
			if cmd >= ${FixtureCommand.CancelSetup} then
				execution.cancel(phase)
				execution.reply[1] = 'returned'
			elseif *argument_kind == 1 then execution.advance(phase, *argument ~= 0)
			elseif *argument_kind == 2 then execution.advance(phase, *argument)
			else execution.advance(phase) end
		end
		${INTEGRATION_TEST_WAIT}
		cmd = *command
	end
	*command = 0
	*active = 0
end
`;
}
