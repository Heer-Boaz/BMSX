local clock<const> = require('cartlib/clock')
local describe_state<const> = require('cartlib/fsm/fsm').describe_state

local transition_recorder<const> = {}
transition_recorder.__index = transition_recorder

local name_states
name_states = function(state, names)
	names[state] = describe_state(state)
	if state.states then
		for _, child in pairs(state.states) do name_states(child, names) end
	end
	return names
end

-- The recorder is loaded only into a traced Scenario cartridge. Immutable
-- instance identity lives in fields 1-3; field 4 publishes complete records
-- from the fixed-capacity array in field 5.
function transition_recorder.new(machine, capacity)
	-- Round storage to a power of two: the word counter and slot mask then
	-- wrap together, without a second publication field or a divided cursor.
	local mask = capacity - 1
	mask = mask | (mask >> 1)
	mask = mask | (mask >> 2)
	mask = mask | (mask >> 4)
	mask = mask | (mask >> 8)
	mask = mask | (mask >> 16)
	capacity = mask + 1
	local records<const> = {}
	for i = 1, capacity do
		records[i] = { 0, 0, '', '', '', false }
	end
	local self<const> = setmetatable({
		machine.target.id .. '.' .. machine.definition.id,
		machine.definition.id,
		capacity,
		0,
		records,
	}, transition_recorder)
	self.machine = machine
	self.names = name_states(machine.definition, {})
	blua32.trace_sink(machine, 'fsm.transition', self)
	return self
end

-- The traced producer calls this only on its actual guard/commit boundary.
-- Publishing the sequence last keeps each retained slot atomic to the
-- suspended scenario consumer.
function transition_recorder:record(lane, previous, target, committed)
	local sequence<const> = self[4] + 1
	local record<const> = self[5][((sequence - 1) & (self[3] - 1)) + 1]
	-- A changed slot generation also exposes overwrite before publication.
	record[1] = sequence
	record[2] = clock.milliseconds()
	local names<const> = self.names
	record[3] = names[lane]
	-- A direct descendant entry starts at the region before a child is selected.
	record[4] = names[previous or lane]
	record[5] = names[target]
	record[6] = committed
	self[4] = sequence
end

function transition_recorder:dispose()
	blua32.trace_sink(self.machine, 'fsm.transition', nil)
end

return transition_recorder
