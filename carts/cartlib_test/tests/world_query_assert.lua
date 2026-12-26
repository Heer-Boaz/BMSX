local collider<const> = require('cartlib/collision/collider_2d_component')
local collision<const> = require('cartlib/collision/collision_2d')
local geometry_pool<const> = require('cartlib/collision/geometry_pool')
local world_query<const> = require('cartlib/collision/world_query_2d')
local prefab<const> = require('cartlib/world/prefab')
local world<const> = require('cartlib/world/world')
local object_2d<const> = require('cartlib/world/object_2d')

local guards<const>, crates<const> = 1, 2
bss geometry: word[64]
bss overlap_workspace: word[128]
collision.use_workspace(overlap_workspace, sizeof(word[128]))
local pool<const> = geometry_pool.new(geometry, 64, 4)
-- An area of 10 by 10 around its owner. A crate heeds nobody.
local define<const> = function(def_id, layer, mask)
	prefab.define({ def_id = def_id, class = object_2d, components = { collider.factory({
		geometry_pool = pool, layer = layer, mask = mask, local_area = { left = -5, top = -5, right = 5, bottom = 5 },
	}) } })
end
define('cartlib_test.guard', guards, guards)
define('cartlib_test.crate', crates, 0)

local begin<const> = function()
	require('cartlib/gx/display').reset_320x240()
	world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1, frame_interval_vblanks = 1,
		ticks = {}, spaces = { 'yard' } })
	world.start()
end
local spawn<const> = function(def_id, x) return world.spawn(def_id, { x = x, y = 20 }):get_component(collider) end

return { kind = 'unit', tests = {
	it_finds_who_is_there_on_the_layers_that_are_asked_for = function()
		begin()
		local first<const>, second<const>, far<const> = spawn('cartlib_test.guard', 20), spawn('cartlib_test.guard', 26), spawn('cartlib_test.guard', 80)
		local crate<const> = spawn('cartlib_test.crate', 23)
		local shape<const>, found<const> = first:resolve_shape(), {}
		assert(world_query.find_overlaps(shape, 23, 20, guards, found) == 2 and #found == 2)
		assert(found[1] ~= found[2] and (found[1] == first or found[1] == second) and (found[2] == first or found[2] == second))
		assert(world_query.find_overlaps(shape, 23, 20, guards | crates, found) == 3 and #found == 3)
		-- A shorter answer leaves nothing of the longer one.
		assert(world_query.find_overlaps(shape, 23, 20, crates, found) == 1 and #found == 1 and found[1] == crate)
		assert(world_query.find_overlaps(shape, 81, 20, guards, found) == 1 and found[1] == far)
		assert(world_query.find_overlaps(shape, 50, 20, guards | crates, found) == 0 and #found == 0)
		world.clear()
	end,
	who_is_moved_or_switched_off_is_no_longer_found_there = function()
		begin()
		local guard<const> = spawn('cartlib_test.guard', 20)
		local shape<const>, found<const> = guard:resolve_shape(), {}
		guard.owner:set_global_position(60, 20)
		assert(world_query.find_overlaps(shape, 20, 20, guards, found) == 0)
		assert(world_query.find_overlaps(shape, 60, 20, guards, found) == 1)
		guard:set_enabled(false)
		assert(world_query.find_overlaps(shape, 60, 20, guards, found) == 0)
		world.clear()
	end,
	colliders_that_do_not_heed_each_other_do_not_collide = function()
		local guard<const>, crate<const> = spawn('cartlib_test.guard', 20), spawn('cartlib_test.crate', 20)
		assert(collision.collides(guard, crate) == nil)
		assert(collision.overlap(guard:resolve_shape(), guard.wox, guard.woy, crate:resolve_shape(), crate.wox, crate.woy) ~= nil)
		world.clear()
	end,
} }
