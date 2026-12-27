-- Questions about a world of tiles: the one that kinematic_movement_component moves in, with a
-- `tile_size`, `tile_origin_x`, `tile_origin_y` and `collision_flags_at_tile(self, tile_x, tile_y)`.

local tile_query_2d<const> = {}

-- The tiles that something goes through between two places on one axis: the first, the last and the
-- step. Ending or beginning at the edge of a tile is not going into it.
local span<const> = function(from, to)
	if to < from then return math.ceil(from) - 1, to // 1, -1 end
	return from // 1, math.ceil(to) - 1, 1
end

-- The share of the way before the near edge of a tile.
local share_before<const> = function(tile, step, size, from, delta)
	if delta == 0 then return 0 end
	local edge<const> = (step > 0 and tile or tile + 1) * size
	return math.max((edge - from) / delta, 0)
end

-- How far does a line come before it goes into a tile with one of the `flags`? Gives the share of its
-- length, from 0 when it begins inside to nearly 1, or nil when it goes past or only touches the edge.
function tile_query_2d.trace_line(tiles, x0, y0, x1, y1, flags)
	local size<const>, flags_at<const> = tiles.tile_size, tiles.collision_flags_at_tile
	local x<const>, y<const> = x0 - tiles.tile_origin_x, y0 - tiles.tile_origin_y
	local dx<const>, dy<const> = x1 - x0, y1 - y0
	local first_column<const>, last_column<const>, column_step<const> = span(x / size, (x + dx) / size)
	local from_y = y
	for column = first_column, last_column, column_step do
		local to_y = y + dy
		if column ~= last_column then
			to_y = y + ((column_step > 0 and column + 1 or column) * size - x) * dy / dx
		end
		local first_row<const>, last_row<const>, row_step<const> = span(from_y / size, to_y / size)
		for row = first_row, last_row, row_step do
			if (flags_at(tiles, column + 1, row + 1) & flags) ~= 0 then
				return math.max(share_before(column, column_step, size, x, dx), share_before(row, row_step, size, y, dy))
			end
		end
		from_y = to_y
	end
end

return tile_query_2d
