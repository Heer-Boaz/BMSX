local clock<const> = require('cartlib/clock')
local tick_group<const> = require('cartlib/world/tick_group')
local world<const> = require('cartlib/world/world')

local elevator_system<const> = {}
local definition_view<const> = world.active_definition_view('elevator_platform')

function elevator_system.update()
	local elevators<const> = definition_view.objects
	local elevator_count<const> = #elevators
	if elevator_count == 0 then
		return
	end
	local player<const> = elevators[1].player
	player.next_vertical_elevator = false
	player.next_vertical_elevator_id = nil
	for i = 1, elevator_count do
		elevators[i]:update_motion()
	end
	player.on_vertical_elevator = player.next_vertical_elevator
	player.vertical_elevator_id = player.next_vertical_elevator_id
end

elevator_system.tick = {
	group = tick_group.gameplay,
	clock_source = clock.gameplay,
	update = elevator_system.update,
}

return elevator_system
