-- A tree keeps what it has to remember for one component in one dense table. Compiled code does not
-- know where in that table its slots are: whoever evaluates or resets it hands over their `base`. So a
-- node that hangs in several places of a tree is compiled once, and has slots of its own in each place.
--
-- An evaluator finds its own slots from `base` on, and those of what it encloses behind them. Every slot
-- starts out `false`, or as an empty table where a Task or Service keeps node memory.

local execution_layout<const> = {}
local root_base<const> = 1

execution_layout.root_base = root_base

-- The slot at `memory_offset` from the base, if it is given, is for node memory.
function execution_layout.new(slot_count, memory_offset)
	return {
		slot_count = slot_count,
		memory_slots = { memory_offset },
		service_offsets = {},
		service_ticks = {},
		is_event_driven = false,
	}
end

-- For what remembers nothing.
execution_layout.stateless = execution_layout.new(0)

-- Gives `inner` a place behind what `layout` has already, and returns how far that is from its base.
function execution_layout.enclose(layout, inner)
	local offset<const> = layout.slot_count
	layout.slot_count = offset + inner.slot_count
	local memory_slots<const>, inner_slots<const> = layout.memory_slots, inner.memory_slots
	for index = 1, #inner_slots do
		memory_slots[#memory_slots + 1] = offset + inner_slots[index]
	end
	local service_offsets<const>, service_ticks<const> = layout.service_offsets, layout.service_ticks
	local inner_offsets<const>, inner_ticks<const> = inner.service_offsets, inner.service_ticks
	for index = 1, #inner_offsets do
		service_offsets[#service_offsets + 1] = offset + inner_offsets[index]
		service_ticks[#service_ticks + 1] = inner_ticks[index]
	end
	layout.is_event_driven = layout.is_event_driven or inner.is_event_driven
	return offset
end

local create_empty_slots<const> = function(count)
	local slots<const> = {}
	for slot = 1, count do
		slots[slot] = false
	end
	return slots
end

-- The bases of the active Services stand in a lane of their own.
function execution_layout.compile_state_factory(layout)
	local empty_state<const>, memory_slots<const> = create_empty_slots(layout.slot_count), layout.memory_slots
	local service_count<const> = #layout.service_offsets
	local empty_lane<const> = service_count > 0 and create_empty_slots(service_count)
	return function()
		local state<const> = table.copy(empty_state)
		for index = 1, #memory_slots do
			state[root_base + memory_slots[index]] = {}
		end
		return state, empty_lane and table.copy(empty_lane)
	end
end

return execution_layout
