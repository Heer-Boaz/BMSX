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

return world_query_2d
