-- Questions about what is in the active space of the world now. For another moment or another
-- place of the colliders, ask collision_2d about their shapes.
local collider_2d_component<const> = require('cartlib/collision/collider_2d_component')
local collision_2d<const> = require('cartlib/collision/collision_2d')
local component_work<const> = require('cartlib/world/component_work')

local world_query_2d<const> = {}
local active_view<const> = component_work.active_view(collider_2d_component)

-- Who is there? Fills `found` with the active colliders on one of `layers` that overlap `shape` at
-- that place, and gives their number. An actor who asks around itself finds itself too, unless
-- its own layer is not one of them.
function world_query_2d.find_overlaps(shape, x, y, layers, found)
	return collision_2d.find_overlaps(shape, x, y, active_view.components, layers, found)
end

-- What does a line from one place to another come across first, on one of `layers`? Gives the share of
-- its length up to there and the collider, or nil when nothing is in the way.
function world_query_2d.trace_line(x0, y0, x1, y1, layers)
	local colliders<const> = active_view.components
	local nearest, found
	for index = 1, #colliders do
		local collider<const> = colliders[index]
		if (collider.layer & layers) ~= 0 then
			local shape<const> = collider:resolve_shape()
			local part<const> = shape and collision_2d.trace_line(x0, y0, x1, y1, shape, collider.wox, collider.woy)
			if part and (found == nil or part < nearest) then nearest, found = part, collider end
		end
	end
	return nearest, found
end

return world_query_2d
