local clock<const> = require('cartlib/clock')

-- The cart's world module lists its tick functions in execution order. Each
-- record is { group, clock_source, update, on_clock_resumed?, clear? }: systems
-- are modules, so a record names a plain function and no instance. Groups must
-- appear in ascending order; within a group the listed order is the order.
-- Configuration only partitions that list into the two clock schedules.
local system_manager<const> = {}

local gameplay_resume_callbacks<const> = {}
local clear_callbacks<const> = {}

-- Each group is { tick group id, last call index, update, delta, ... }.
local bind_schedule<const> = function(ticks, active_clocks, gameplay_delta, frame_delta)
	local groups<const> = {}
	local calls
	local group
	for index = 1, #ticks do
		local tick<const> = ticks[index]
		local clock_source<const> = tick.clock_source
		if (clock_source & active_clocks) ~= 0 then
			if tick.group ~= group then
				group = tick.group
				calls = { group, 2 }
				groups[#groups + 1] = calls
			end
			local cursor<const> = calls[2] + 1
			calls[cursor] = tick.update
			calls[cursor + 1] = clock_source == clock.gameplay and gameplay_delta or frame_delta
			calls[2] = cursor + 1
		end
	end
	return groups
end

-- Returns the schedule with gameplay work and the frame-only schedule.
function system_manager.configure(ticks, gameplay_delta, frame_delta)
	for index = #gameplay_resume_callbacks, 1, -1 do
		gameplay_resume_callbacks[index] = nil
	end
	for index = #clear_callbacks, 1, -1 do
		clear_callbacks[index] = nil
	end
	local previous_group = nil
	for index = 1, #ticks do
		local tick<const> = ticks[index]
		if previous_group ~= nil and tick.group < previous_group then
			error('tick functions must be listed in tick-group order')
		end
		previous_group = tick.group
		local on_clock_resumed<const> = tick.on_clock_resumed
		if on_clock_resumed ~= nil and tick.clock_source == clock.gameplay then
			gameplay_resume_callbacks[#gameplay_resume_callbacks + 1] = on_clock_resumed
		end
		local clear<const> = tick.clear
		if clear ~= nil then
			clear_callbacks[#clear_callbacks + 1] = clear
		end
	end
	return bind_schedule(ticks, clock.gameplay | clock.frame, gameplay_delta, frame_delta),
		bind_schedule(ticks, clock.frame, gameplay_delta, frame_delta)
end

-- Clock-bound systems publish resume ownership on their static tick records.
-- Dispatch is paid only at the explicit clock boundary.
function system_manager.resume_gameplay()
	for index = 1, #gameplay_resume_callbacks do
		gameplay_resume_callbacks[index]()
	end
end

-- World clear resets the scheduled systems' retained per-generation state.
function system_manager.reset()
	for index = 1, #clear_callbacks do
		clear_callbacks[index]()
	end
end

return system_manager
