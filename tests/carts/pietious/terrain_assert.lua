local assets<const> = require('bmsx/assets')
local layout<const> = require('room/terrain_layout')
local gp0<const> = require('cartlib/gx/gp0')
local tape<const> = assets.bin_pietious_terrain_tape_addr
local art<const>: *word = layout.art

local tile<const> = function(directory, x, y)
	local rows<const>: *word = tape + directory
	local row<const>: *u8 = tape + rows[y]
	local i = 1
	while i < row[0] do
		local offset<const> = x - row[i]
		if offset >= 0 and offset < row[i + 1] then
			return art[row[i + 2 + offset] - 1]
		end
		i = i + row[i + 1] + 2
	end
end

return { kind = 'unit', tests = {
	room_art = function()
		for ordinal = 0, #layout.art - 1 do
			local image<const>: *gx_image = art[ordinal]
			assert(image.size == gp0.pair16(8, 8) and image.tiles == 0)
		end
		local door<const> = layout.rooms[107].base.tape
		assert(tile(door, 15, 2) == assets.image_backworld_ul_dark_addr)
		assert(tile(door, 15, 3) == assets.image_backworld_dl_addr)
		assert(tile(door, 15, 4) == assets.image_backworld_ur_addr)
		local stairs<const> = layout.rooms[109]
		assert(tile(stairs.base.tape, 29, 17) ~= assets.image_castle_stairs_l_addr)
		assert(tile(stairs.stairs_open.tape, 29, 17) == assets.image_castle_stairs_l_addr)
		assert(tile(stairs.stairs_open.tape, 30, 17) == assets.image_castle_stairs_r_addr)
		local seal<const> = layout.rooms[100]
		assert(tile(seal.base.dissolve[1], 0, 3) == assets.image_frontworld_l_addr)
		assert(tile(seal.base.dissolve[7], 0, 3) == nil)
		assert(tile(seal.seal_cleared.tape, 0, 3) ~= assets.image_frontworld_l_addr)
	end,
} }
