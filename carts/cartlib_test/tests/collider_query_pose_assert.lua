local object_2d<const> = require('cartlib/world/object_2d')
local collider<const> = require('cartlib/collision/collider_2d_component')
local collision<const> = require('cartlib/collision/collision_2d')
local geometry_pool<const> = require('cartlib/collision/geometry_pool')
local prefab<const> = require('cartlib/world/prefab')
local world<const> = require('cartlib/world/world')

bss geometry: word[32]
bss overlap_workspace: word[32]
collision.use_workspace(overlap_workspace, sizeof(word[32]))
local pool<const> = geometry_pool.new(geometry, 64, 2)
prefab.define({ def_id = 'cartlib_test.query_body', class = object_2d,
	transform = { xx = 1, xy = 0, yx = 1, yy = 1, ox = 10, oy = 10 },
	components = { collider.factory({ geometry_pool = pool, local_affine = { 1, 0, 0, 1, 2, 1 },
		local_area = { left = 0, top = 0, right = 4, bottom = 4 } }) },
})
prefab.define({ def_id = 'cartlib_test.query_target', class = object_2d,
	x = 57.25, y = 33.25,
	components = { collider.factory({ geometry_pool = pool,
		local_area = { left = 0, top = 0, right = 0.5, bottom = 0.5 } }) },
})

-- Would they overlap if `a` stood that much further?
local overlaps_after<const> = function(a, b, delta_x, delta_y)
	return collision.overlap(a:resolve_shape(), a.wox + delta_x, a.woy + delta_y, b:resolve_shape(), b.wox, b.woy)
end

return { kind = 'unit', tests = {
	candidate_displacement_preserves_exact_shape_and_live_pose = function()
		local actor<const> = world.spawn('cartlib_test.query_body', {})
		local target<const> = world.spawn('cartlib_test.query_target', {})
		local body<const> = actor:get_component(collider)
		local probe<const> = target:get_component(collider)
		local pose<const> = actor
		pose:get_global_transform()
		local shape<const> = body:resolve_shape()
		local basis_revision<const>, origin_revision<const> = pose._basis_revision, pose._origin_revision
		assert(collision.collides(body, probe) == nil, 'current pose unexpectedly intersects the candidate target')
		local candidate<const> = overlaps_after(body, probe, 40, 20)
		assert(candidate ~= nil, 'world displacement lost the actual collider attachment or shear')
		local normal_x<const>, normal_y<const> = candidate.normal.x, candidate.normal.y
		local depth<const>, point_x<const>, point_y<const> = candidate.depth, candidate.point.x, candidate.point.y
		for _ = 1, 64 do
			assert(overlaps_after(body, probe, 40, 20) == candidate,
				'candidate query replaced its retained contact record')
		end
		assert(pose.ox == 10 and pose.oy == 10 and pose.wox == 10 and pose.woy == 10
			and pose._basis_revision == basis_revision and pose._origin_revision == origin_revision
			and body:resolve_shape() == shape
			and body.wox == 13 and body.woy == 11,
			'candidate query published or restored actor/collider authority or invalidated geometry')
		assert(collision.collides(body, probe) == nil, 'a candidate displacement leaked into the next query')
		target:set_global_position(53.25, 34.25)
		assert(overlaps_after(body, probe, 40, 20) == nil,
			'candidate query replaced the exact sheared polygon with its broadphase box')
		target:set_global_position(57.25, 33.25)
		actor:set_global_position(50, 30)
		local committed<const> = collision.collides(body, probe)
		assert(committed ~= nil and committed.normal.x == normal_x and committed.normal.y == normal_y
			and committed.depth == depth and committed.point.x == point_x and committed.point.y == point_y,
			'candidate contact differs from the same actual committed world displacement')
		body:set_local_origin(20, 1)
		assert(collision.collides(body, probe) == nil)
		body:set_local_affine(1, 0, 0, 1, 2, 1)
		assert(collision.collides(body, probe) ~= nil)
		body:set_local_area(0, 0, 1, 1)
		assert(collision.collides(body, probe) == nil)
		world.clear()
	end,
} }
