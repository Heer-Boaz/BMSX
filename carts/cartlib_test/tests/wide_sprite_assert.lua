local rom<const> = require('data')
local world<const> = require('cartlib/world/world')
local prefab<const> = require('cartlib/world/prefab')
local object_2d<const> = require('cartlib/world/object_2d')
local commands<const> = require('cartlib/gx/command_list')
local atlas<const> = require('cartlib/gx/atlas')
local vram<const> = require('cartlib/gx/vram')
local gp0<const> = require('cartlib/gx/gp0')
local sprite<const> = require('cartlib/component/sprite_component')

-- `wide` is 300x8: 256 columns on the first texture page and 44 on the second.
prefab.define({ def_id = 'cartlib_test.wide', class = object_2d, x = 10, y = 20,
	components = { sprite.factory({ imgid = rom.image_wide }) } })
bss draw: word[40]

-- Every drawn rectangle as 'x+width@u', where u is the first texture column.
local rectangles<const> = function(visual)
	commands.init(draw, #draw)
	visual:draw(draw)
	local list<const>: *gx_command_list = draw
	local packets<const>: *word = draw + sizeof(gx_command_list)
	local count<const> = (list.cursor - packets) >> 2
	local found = ''
	local index = 0
	while index < count do
		if packets[index] >> 24 == gp0.draw_raw_textured_rectangle >> 24 then
			found = found .. (packets[index + 1] & 0xffff) .. '+' .. (packets[index + 3] & 0xffff)
				.. '@' .. (packets[index + 2] & 0xff) .. ' '
			index = index + 4
		else
			index = index + 1
		end
	end
	return found
end

local draws<const> = function(visual, expected)
	local found<const> = rectangles(visual)
	assert(found == expected, found)
end

return {
	kind = 'unit',
	tests = {
		a_sprite_draws_an_image_wider_than_a_texture_page = function()
			vram.configure(2)
			atlas.load(rom.texture_wide)
			local visual<const> = world.spawn('cartlib_test.wide', {}):get_component(sprite)
			draws(visual, '10+256@0 266+44@0 ')
			visual.flip_h = true
			draws(visual, '54+256@255 10+44@43 ')
			visual:set_region(250, 0, 20, 8)
			draws(visual, '24+6@255 10+14@13 ')
			visual.flip_h = false
			draws(visual, '10+6@250 16+14@0 ')
			visual:set_region(260, 0, 20, 8)
			draws(visual, '10+20@4 ')
			visual:clear_region()
			visual:set_presentation_basis(2, 0, 0, 1)
			commands.init(draw, #draw)
			visual:draw(draw)
			local list<const>: *gx_command_list = draw
			assert(list.cursor - draw - sizeof(gx_command_list) >= 18 * sizeof(word), 'two scaled quads')
			world.clear()
		end,
	},
}
