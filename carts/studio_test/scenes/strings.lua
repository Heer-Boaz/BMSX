local rom<const> = require('bmsx/assets')
local scenes<const> = require('cartlib/world/scene_library')
local prefab<const> = require('cartlib/world/prefab')
local object_2d<const> = require('cartlib/world/object_2d')
local text<const> = require('cartlib/text/text_component')
local tiny_font<const> = require('tiny_font')
local sprite<const> = require('cartlib/component/sprite_component')
local root_scene<const> = require('scenes/root')
local string_scene<const> = {}

function string_scene.register()
	prefab.define({ def_id = 'studio_test.literal_string', class = object_2d,
		scale_x = 2, scale_y = 2,
		components = { text.factory({ text = 'LIT' .. 'ERAL', color = 0xffffffff, font = tiny_font }) } })
	prefab.define({ def_id = 'studio_test.imported_string', class = object_2d,
		scale_x = 2, scale_y = 2,
		components = { text.factory({ text = root_scene.id .. ' TEXT', color = 0xff26a3bb, font = tiny_font }) } })
	prefab.define({ def_id = 'studio_test.string_sprite', class = object_2d,
		scale_x = 4, scale_y = 4,
		components = { sprite.factory({ imgid = rom.image_studio_test_marker }) } })

	scenes.register('studio_test.strings', { objects = {
		{ member_id = 'literal', definition_id = 'studio_test.literal_string', x = 24, y = 32 },
		{ member_id = 'imported', definition_id = 'studio_test.imported_string', x = 24, y = 64 },
		{ member_id = 'sprite', definition_id = 'studio_test.string_sprite', x = 24, y = 104 },
	} })
end

return string_scene
