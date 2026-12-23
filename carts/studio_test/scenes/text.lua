local rom<const> = require('data')
local tiny_font<const> = require('tiny_font')
local scenes<const> = require('cartlib/world/scene_library')
local prefab<const> = require('cartlib/world/prefab')
local object_2d<const> = require('cartlib/world/object_2d')
local text_component<const> = require('cartlib/text/text_component')
local font<const> = require('cartlib/font')
local text_scene<const> = {}

function text_scene.register()
	font.define('studio_test.caption', {
		glyphs = {
			['S'] = rom.image_tiny_font_0x53, ['T'] = rom.image_tiny_font_0x54,
			['U'] = rom.image_tiny_font_0x55, ['D'] = rom.image_tiny_font_0x44,
			['I'] = rom.image_tiny_font_0x49, ['O'] = rom.image_tiny_font_0x4f,
			['?'] = rom.image_tiny_font_0x3f, [' '] = rom.image_tiny_font_0x20,
		},
		line_height = 10, advance_padding = 2,
	})
	prefab.define({ def_id = 'studio_test.caption', class = object_2d,
		defaults = { font = font.get('studio_test.caption'), text = 'STUDIO', color = 0xff26a3bb },
		components = { function(owner) return text_component.new(owner, owner) end } })
	prefab.define({ def_id = 'studio_test.default_text', class = object_2d,
		components = { text_component.factory({ text = 'Default', color = 0xffbd7841, font = tiny_font }) } })
	scenes.register('studio_test.text', { objects = {
		{ member_id = 'caption', definition_id = 'studio_test.caption', x = 32, y = 48,
			options = { text = 'STUDIO' } },
		{ member_id = 'default', definition_id = 'studio_test.default_text', x = 32, y = 80 },
	} })
end

return text_scene
