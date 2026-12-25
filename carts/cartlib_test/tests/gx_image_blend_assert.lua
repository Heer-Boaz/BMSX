local atlas<const> = require('cartlib/gx/atlas')
local vram<const> = require('cartlib/gx/vram')
local gp0<const> = require('cartlib/gx/gp0')
local gx_gpu<const> = require('cartlib/gx/gpu')
local image<const> = require('cartlib/gx/image')
local commands<const> = require('cartlib/gx/command_list')
local dma<const> = require('cartlib/dma')

-- A Direct16 texture of one colour: an IMGDEC repeat token and its word.
struct blend_test_texture
	texture: gx_texture
	placement: gx_page_placement
	token: word
	fill: word
end

-- 'ink' and 'opq', each with its terminating zero.
rodata names: word[2] = { 0x006b6e69, 0x0071706f }
-- Red texels: those of `ink` have bit 15 set, those of `opq` do not.
rodata fills: word[2] = { 0x801f801f, 0x001f001f }
bss textures: blend_test_texture[2]
bss pages: gx_page[2]
bss sprites: gx_image[2]
bss draw: word[73]

local gp0_port<const>: *word = 0x0801023c
local gp1_port<const>: *word = 0x08010240
local side<const> = 64
local white<const>, grey<const>, green<const>, blue<const> = 0xffffffff, 0xff808080, 0xff00ff00, 0xff0000ff

local sprite<const> = function(index)
	return sprites + index * sizeof(gx_image)
end

-- Loads both textures; returns the framebuffer drawn to.
local prepare<const> = function()
	local target<const>, _<const>, page_size<const> = vram.configure(2)
	gx_gpu.draw_target(target, page_size)
	for index = 0, 1 do
		local id<const> = textures + index * sizeof(blend_test_texture)
		local record<const>: *blend_test_texture = id
		record.token = 0x40000000 | ((side * side >> 1) - 1)
		record.fill = fills[index]
		record.texture.stream = id + sizeof(gx_texture) + sizeof(gx_page_placement)
		record.texture.stream_words = 2
		record.texture.mode = gp0.texture_mode_direct16
		record.texture.word_width = side
		record.texture.height = side
		record.texture.texture_words = side * side >> 1
		record.texture.clut_words = 0
		record.texture.page_count = 1
		record.texture.name = names + index * sizeof(word)
		record.placement.page = pages + index * sizeof(gx_page)
		record.placement.x, record.placement.y = 0, 0
		pages[index].mode, pages[index].clut = 0, 0
		local source<const>: *gx_image = sprite(index)
		source.texture = id
		source.page = pages + index * sizeof(gx_page)
		source.command = gp0.draw_raw_textured_rectangle | 0x00808080
		source.size = gp0.pair16(8, 8)
		source.uv0, source.uv1 = gp0.uv(0, 0), gp0.uv(7, 0)
		source.uv2, source.uv3 = gp0.uv(0, 7), gp0.uv(7, 7)
		atlas.load(id)
	end
	return target
end

-- The colour the GPU holds at a framebuffer position, once all sent work is done.
local pixel<const> = function(target, x, y)
	dma.wait0_idle()
	dma.wait1_idle()
	*gp0_port = 0xc0000000
	*gp0_port = ((target & 0xffff) + x) | (((target >> 16) + y) << 16)
	*gp0_port = 1 | (1 << 16)
	while (*gp1_port & 0x08000000) == 0 do
	end
	return *gp0_port & 0x7fff
end

-- What the target holds where `route` drew over `background`, as four hex
-- digits; beside it the background has to be left as it was.
local drawn<const> = function(target, background, route)
	commands.init(draw, #draw)
	commands.begin(draw, gp0.draw_mode_blend_half, target)
	commands.rect(draw, 0, 0, 24, 8, background)
	route()
	commands.submit(draw)
	assert(pixel(target, 20, 4) == pixel(target, 12, 4), 'the draw reached beyond its image')
	return string.format('%04x', pixel(target, 4, 4))
end

local is<const> = function(found, expected)
	assert(found == expected, found)
end

return {
	kind = 'unit',
	tests = {
		an_image_blends_with_the_target_as_its_blend_says = function()
			local target<const> = prepare()
			local ink<const> = sprite(0)
			local over<const> = function(background, blend)
				return drawn(target, background, function() image.draw(ink, draw, 0, 0, white, 0, blend) end)
			end
			is(over(green, gp0.blend_none), '001f')
			is(over(green, gp0.blend_half), '01ef')
			is(over(green, gp0.blend_add), '03ff')
			is(over(white, gp0.blend_subtract), '7fe0')
			is(over(green, gp0.blend_quarter), '03e7')
			-- An opaque image after a blended one is opaque again.
			is(over(green, gp0.blend_none), '001f')
		end,
		blended_and_opaque_images_follow_each_other_in_one_list = function()
			local target<const> = prepare()
			local ink<const> = sprite(0)
			-- Each image stands beside the one before it. The blend of one must not
			-- reach the next, also where the draw mode of the list stays as it is.
			local blends<const> = {
				gp0.blend_none, gp0.blend_half, gp0.blend_half, gp0.blend_none,
				gp0.blend_add, gp0.blend_subtract, gp0.blend_none,
			}
			local expected<const> = { '001f', '2117', '2117', '001f', '421f', '4200', '001f' }
			commands.init(draw, #draw)
			commands.begin(draw, gp0.draw_mode_blend_half, target)
			commands.rect(draw, 0, 0, 64, 8, grey)
			for index = 1, #blends do
				image.draw(ink, draw, (index - 1) * 8, 0, white, 0, blends[index])
			end
			commands.submit(draw)
			for index = 1, #blends do
				is(string.format('%04x', pixel(target, (index - 1) * 8 + 4, 4)), expected[index])
			end
			is(string.format('%04x', pixel(target, 60, 4)), '4210')
		end,
		every_image_route_blends = function()
			local target<const> = prepare()
			local ink<const> = sprite(0)
			-- A tinted image: half of its red is added.
			is(drawn(target, green, function() image.draw(ink, draw, 0, 0, grey, 0, gp0.blend_add) end), '03ef')
			is(drawn(target, green, function() image.draw(ink, draw, 0, 0, white, 3, gp0.blend_add) end), '03ff')
			is(drawn(target, green, function()
				image.draw_source_rect(ink, draw, 2, 2, 8, 8, 0, 0, white, 0, gp0.blend_quarter)
			end), '03e7')
			is(drawn(target, green, function()
				image.draw_affine(ink, draw, 0, 0, 8, 0, 0, 8, 0, white, gp0.blend_add)
			end), '03ff')
			is(drawn(target, green, function()
				image.draw_affine(ink, draw, 0, 0, 8, 0, 0, 8, 0, grey, gp0.blend_add)
			end), '03ef')
			is(drawn(target, green, function()
				image.draw_affine(ink, draw, 0, 0, 8, 0, 0, 8, 0, white, gp0.blend_none)
			end), '001f')
		end,
		a_texel_without_bit_15_is_drawn_as_it_is = function()
			local target<const> = prepare()
			local opaque<const> = sprite(1)
			is(drawn(target, green, function() image.draw(opaque, draw, 0, 0, white, 0, gp0.blend_add) end), '001f')
			is(drawn(target, green, function()
				image.draw_affine(opaque, draw, 0, 0, 8, 0, 0, 8, 0, white, gp0.blend_add)
			end), '001f')
		end,
		a_shaded_triangle_blends_by_the_draw_mode_of_the_list = function()
			local target<const> = prepare()
			is(drawn(target, green, function()
				commands.gouraud_triangle(draw, 0, 0, blue, 16, 0, blue, 0, 16, blue)
			end), '7c00')
			is(drawn(target, green, function()
				commands.mode(draw, gp0.draw_mode_blend_add)
				commands.semitransparent_gouraud_triangle(draw, 0, 0, blue, 16, 0, blue, 0, 16, blue)
			end), '7fe0')
		end,
	},
}
