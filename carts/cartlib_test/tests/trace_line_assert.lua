local collider<const> = require('cartlib/collision/collider_2d_component')
local geometry_pool<const> = require('cartlib/collision/geometry_pool')
local tile_query<const> = require('cartlib/collision/tile_query_2d')
local world_query<const> = require('cartlib/collision/world_query_2d')
local prefab<const> = require('cartlib/world/prefab')
local world<const> = require('cartlib/world/world')
local object_2d<const> = require('cartlib/world/object_2d')

local walls<const>, doors<const> = 1, 2
bss geometry: word[640]
local pool<const> = geometry_pool.new(geometry, 64, 40)
local define<const> = function(def_id, layer)
	prefab.define({ def_id = def_id, class = object_2d, components = { collider.factory({
		geometry_pool = pool, layer = layer, mask = 0, local_area = { left = 0, top = 0, right = 10, bottom = 10 },
	}) } })
end
define('cartlib_test.wall', walls)
define('cartlib_test.door', doors)

-- The same rooms twice: as tiles, and as objects with a collider.
local map<const> = {
	'..#.....',
	'..#.##..',
	'....#...',
	'.#..D..#',
	'#...#...',
	'...#....',
}
local tiles<const> = { tile_size = 10, tile_origin_x = 30, tile_origin_y = -20 }
function tiles:collision_flags_at_tile(tile_x, tile_y)
	local row<const> = map[tile_y]
	if row == nil then return 0 end
	local tile<const> = string.sub(row, tile_x, tile_x)
	return tile == '#' and walls or tile == 'D' and doors or 0
end

local begin<const> = function()
	require('cartlib/gx/display').reset_320x240()
	world.configure({ framebuffer_count = 1, gameplay_interval_vblanks = 1, frame_interval_vblanks = 1,
		ticks = {}, spaces = { 'house' } })
	world.start()
	for tile_y = 1, #map do
		for tile_x = 1, #map[1] do
			local flags<const> = tiles:collision_flags_at_tile(tile_x, tile_y)
			if flags ~= 0 then
				world.spawn(flags == walls and 'cartlib_test.wall' or 'cartlib_test.door',
					{ x = tiles.tile_origin_x + (tile_x - 1) * 10, y = tiles.tile_origin_y + (tile_y - 1) * 10 })
			end
		end
	end
end

-- Asks both, from the corner of the map, and expects them to agree.
local trace<const> = function(x0, y0, x1, y1, layers)
	x0, y0 = x0 + tiles.tile_origin_x, y0 + tiles.tile_origin_y
	x1, y1 = x1 + tiles.tile_origin_x, y1 + tiles.tile_origin_y
	local by_tiles<const> = tile_query.trace_line(tiles, x0, y0, x1, y1, layers)
	local by_colliders<const> = world_query.trace_line(x0, y0, x1, y1, layers)
	assert(by_tiles == by_colliders or by_tiles and by_colliders and math.abs(by_tiles - by_colliders) < 0.000001,
		x0 .. ', ' .. y0 .. ' to ' .. x1 .. ', ' .. y1 .. ': ' .. tostring(by_tiles) .. ' and ' .. tostring(by_colliders))
	return by_tiles
end

return { kind = 'unit', tests = {
	a_line_stops_at_the_first_thing_in_its_way = function()
		begin()
		assert(trace(5, 15, 75, 15, walls) == 15 / 70) -- the wall at 20, not the one behind it
		assert(trace(75, 15, 5, 15, walls) == 15 / 70) -- and from the other side the one that ends at 60
		assert(trace(5, 35, 5, 5, walls) == nil)
		assert(trace(25, 5, 25, 35, walls) == 0) -- begins inside
		assert(trace(35, 35, 65, 35, walls) == nil and trace(35, 35, 65, 35, walls | doors) == 5 / 30)
		world.clear()
	end,
	what_a_line_only_touches_does_not_stop_it = function()
		begin()
		assert(trace(30, 5, 30, 18, walls) == nil) -- along the side of a wall
		assert(trace(30, 5, 38, 5, walls) == nil) -- away from it
		assert(trace(30, 5, 29, 5, walls) == 0) -- into it
		assert(trace(5, 35, 15, 45, walls) == nil) -- between two walls that touch at a corner
		assert(trace(12, 12, 12, 12, walls) == nil and trace(22, 12, 22, 12, walls) == 0) -- to where it is
		world.clear()
	end,
	tiles_and_colliders_give_the_same_answer = function()
		begin()
		local clear, blocked = 0, 0
		local seed = 7
		local any<const> = function(limit)
			seed = (seed * 16807) % 2147483647
			return seed % limit
		end
		for _ = 1, 600 do
			-- Whole numbers meet corners and edges, the others all that is in between.
			local scale<const> = any(2) == 0 and 1 or 0.37
			local found<const> = trace(any(80 / scale) * scale, any(60 / scale) * scale, any(80 / scale) * scale, any(60 / scale) * scale, walls)
			if found then blocked = blocked + 1 else clear = clear + 1 end
		end
		assert(clear > 100 and blocked > 100, clear .. ' clear, ' .. blocked .. ' blocked')
		world.clear()
	end,
} }
