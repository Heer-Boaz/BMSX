local rom<const> = require('bmsx/assets')
local scene_library<const> = require('cartlib/world/scene_library')
local presentation<const> = require('presentation')
local hangar_ship<const> = require('hangar_ship')

local hangar_scene<const> = { id = 'nemesis_s.hangar' }

function hangar_scene.register()
	scene_library.register(hangar_scene.id, {
		objects = {
			{
				member_id = 'background',
				definition_id = presentation.sprite_definition_id,
				options = {
					images = { rom.image_title_hangar_1_addr, rom.image_title_hangar_2_addr },
				},
			},
			{
				member_id = 'ship',
				definition_id = hangar_ship.definition_id,
				x = 48, y = 129,
			},
			{
				member_id = 'foreground',
				definition_id = presentation.sprite_definition_id,
				x = 0, y = 128,
				options = {
					imgid = rom.image_title_hangar_bottom_hider_addr,
					order = 4,
				},
			},
		},
	})
end

return hangar_scene
