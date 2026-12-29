local rom<const> = require('data')
local prefab<const> = require('cartlib/world/prefab')
local object_2d<const> = require('cartlib/world/object_2d')
local world<const> = require('cartlib/world/world')
local commands<const> = require('cartlib/gx/command_list')
local atlas<const> = require('cartlib/gx/atlas')
local vram<const> = require('cartlib/gx/vram')
local gp0<const> = require('cartlib/gx/gp0')
local gx_gpu<const> = require('cartlib/gx/gpu')
local image<const> = require('cartlib/gx/image')
local dma<const> = require('cartlib/dma')
local camera<const> = require('cartlib/component/camera_2d_component')
local font<const> = require('cartlib/font')
local text_component<const> = require('cartlib/text/text_component')

local gp0_port<const>: *word = 0x0801023c
local gp1_port<const>: *word = 0x08010240
local red<const>, green<const>, blue<const> = 0xffff0000, 0xff00ff00, 0xff0000ff

prefab.define({ def_id = 'cartlib_test.zooming', class = object_2d, x = 100, y = 40,
	components = { camera.factory({}) } })
font.define('cartlib_test.squares', { glyphs = { ['?'] = rom.image_collision_tile }, line_height = 8 })
prefab.define({ def_id = 'cartlib_test.squares', class = object_2d,
	components = { text_component.factory({ font = font.get('cartlib_test.squares') }) } })
-- So few that the packets of one layer have to go to the GPU in parts.
bss packets: word[256]

local target
local draw<const> = commands.new(packets, #packets)

-- The color that the GPU holds at a place on the screen: 001f is red, 03e0 green and 7c00 blue.
local pixel<const> = function(x, y)
	dma.wait0_idle()
	*gp0_port = 0xc0000000
	*gp0_port = ((target & 0xffff) + x) | (((target >> 16) + y) << 16)
	*gp0_port = 1 | (1 << 16)
	while (*gp1_port & 0x08000000) == 0 do
	end
	return *gp0_port & 0x7fff
end

local is<const> = function(x, y, expected)
	local found<const> = pixel(x, y)
	assert(found == expected, ('at %d, %d is %04x and not %04x'):format(x, y, found, expected))
end

-- The camera stands at 100, 40, and what is at 160, 70 stays at 60, 30 on the screen.
local look<const> = function(scale)
	local eye<const> = world.spawn('cartlib_test.zooming', {}):get_component(camera)
	local page<const>, _<const>, page_size<const> = vram.configure(2)
	target = page
	gx_gpu.draw_target(target, page_size)
	atlas.load(rom.texture_collision)
	commands.begin(draw, gp0.draw_mode_blend_half, target)
	draw:clear(target, page_size, 0xff000000)
	eye.zoom, eye.focus_x, eye.focus_y = scale, 60, 30
	eye:draw(draw)
	return eye
end

return {
	kind = 'unit',
	tests = {
		a_layer_comes_near_and_the_next_one_does_not = function()
			local eye<const> = look(3)
			draw:rect(160, 70, 170, 80, red)
			draw:line(150, 70, 150, 80, green)
			draw:gouraud_triangle(180, 70, blue, 190, 70, blue, 180, 80, blue)
			eye.zoom = 1
			eye:draw(draw)
			draw:rect(160, 110, 170, 120, red)
			commands.submit(draw)
			is(60, 30, 0x001f)
			is(89, 59, 0x001f)
			is(91, 40, 0)
			is(30, 45, 0x03e0)
			is(125, 35, 0x7c00)
			is(119, 35, 0)
			is(69, 79, 0x001f)
			is(71, 79, 0)
			world.clear()
		end,
		a_layer_goes_further_away = function()
			look(0.5)
			draw:rect(100, 40, 160, 70, red)
			commands.submit(draw)
			is(29, 20, 0)
			is(30, 15, 0x001f)
			is(59, 29, 0x001f)
			is(60, 29, 0)
			world.clear()
		end,
		more_images_than_the_list_can_hold_as_quads = function()
			look(2)
			-- Of two by two. The last ones have a point above them, which has to go to the GPU between them.
			for index = 0, 44 do
				image.blit(rom.image_collision_tile, draw, 160 + index * 2, 70)
				if index >= 35 then draw:rect(160 + index * 2, 60, 162 + index * 2, 62, green) end
			end
			commands.submit(draw)
			for index = 0, 44 do
				is(61 + index * 4, 11, index >= 35 and 0x03e0 or 0)
				is(61 + index * 4, 31, 0x7fff)
				is(61 + index * 4, 35, 0)
			end
			world.clear()
		end,
		a_text_beyond_the_size_of_the_page_shows_where_the_camera_looks = function()
			look(1)
			local text<const> = world.spawn('cartlib_test.squares', { x = 350, y = 0 }):get_component(text_component)
			text:set_text(('?\n'):rep(40))
			text:draw(draw)
			commands.submit(draw)
			is(251, 1, 0x7fff)
			is(251, 233, 0x7fff)
			world.clear()
			look(0.5)
			local far<const> = world.spawn('cartlib_test.squares', { x = 600, y = 440 }):get_component(text_component)
			far:set_text('?')
			far:draw(draw)
			commands.submit(draw)
			is(280, 215, 0x7fff)
			world.clear()
		end,
		a_model_that_fills_the_list_comes_along = function()
			look(0.5)
			local command<const>, xy0<const>, xy1<const>, xy2<const>, order<const> = {}, {}, {}, {}, {}
			for index = 1, 150 do
				command[index], order[index] = 0x2000ff00, index
				xy0[index], xy1[index], xy2[index] = gp0.pair16(160, 70), gp0.pair16(200, 70), gp0.pair16(160, 110)
			end
			draw:triangle_words_batch(command, xy0, xy1, xy2, order, 150)
			commands.submit(draw)
			is(61, 31, 0x03e0)
			is(59, 31, 0)
			is(61, 48, 0x03e0)
			is(61, 51, 0)
			world.clear()
		end,
	},
}
