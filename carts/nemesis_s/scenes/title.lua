local rom<const> = require('bmsx/assets')
local scene_library<const> = require('cartlib/world/scene_library')
local presentation<const> = require('presentation')

local title_scene<const> = { id = 'nemesis_s.title' }

function title_scene.register()
	scene_library.register(title_scene.id, {
		objects = {
			{
				member_id = 'background',
				definition_id = presentation.sprite_definition_id,
				options = {
					images = { rom.image_title_screen_1_addr, rom.image_title_screen_2_addr },
				},
			},
			{
				member_id = 'selector',
				definition_id = presentation.sprite_definition_id,
				x = 80, y = 136,
				options = {
					imgid = rom.image_title_selector_addr,
					order = 1,
				},
			},
			{
				member_id = 'selection_cover',
				definition_id = presentation.cover_definition_id,
				options = {
					width = 64,
					height = 8,
					color = 0xff000000,
					order = 2,
					visible = false,
				},
				x = 104, y = 136,
			},
		},
	})
end

return title_scene
