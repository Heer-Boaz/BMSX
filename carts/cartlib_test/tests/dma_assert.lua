local world<const> = require('cartlib/world/world')
local prefab<const> = require('cartlib/world/prefab')
local object_2d<const> = require('cartlib/world/object_2d')
local custom_visual_2d_component<const> = require('cartlib/component/custom_visual_2d_component')
local camera<const> = require('cartlib/component/camera_2d_component')
local commands<const> = require('cartlib/gx/command_list')
local dma<const> = require('cartlib/dma')
local display<const> = require('cartlib/gx/display')

local gp0<const>: *word = 0x0801023c
local gp1<const>: *word = 0x08010240
local dma0_status<const>: *word = 0x0800001c

-- An image of 16 by 1 in a corner of VRAM that nothing else uses.
rodata image: word[11] = { 0xa0000000, 0x01ff03f0, 0x00010010,
	0x00020001, 0x00040003, 0x00060005, 0x00080007, 0x000a0009, 0x000c000b, 0x000e000d, 0x0010000f }
rodata numbers: word[4] = { 11, 22, 33, 44 }
bss copied: word[4]

local many<const> = function(_, draw)
	for _ = 1, 600 do draw:rect(0, 0, 1, 1, 0xffff0000) end
end
-- The camera sends the first half, and the second half has to wait for it.
prefab.define({ def_id = 'cartlib_test.busy', class = object_2d, components = {
	custom_visual_2d_component.factory({ id_local = 'first', order = 1, draw = many }),
	camera.factory({ order = 2 }),
	custom_visual_2d_component.factory({ id_local = 'second', order = 3, draw = many }),
} })

display.reset_320x240()
world.configure(require('world_module'))
world.start()

local render<const> = function()
	world.spawn('cartlib_test.busy', {})
	world.render()
	assert((*dma0_status & 1) ~= 0, 'the packets of the world are no longer on their way')
end

return {
	kind = 'unit',
	tests = {
		a_copy_arrives_right_after_the_world_was_drawn = function()
			render()
			dma.copy_ram_words(numbers, copied, 4)
			dma.wait()
			for index = 0, 3 do assert(copied[index] == numbers[index], 'the copy did not arrive') end
			assert(not commands.unsent())
			world.clear()
		end,
		an_image_arrives_right_after_the_world_was_drawn = function()
			render()
			dma.copy_to_gp0(image, 11)
			dma.wait()
			*gp0 = 0xc0000000
			*gp0 = 0x01ff03f0
			*gp0 = 0x00010010
			while (*gp1 & 0x08000000) == 0 do end
			for index = 3, 10 do assert(*gp0 == image[index], 'the image did not arrive') end
			world.clear()
		end,
	},
}
