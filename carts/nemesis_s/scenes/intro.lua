local rom<const> = require('bmsx/assets')
local scene_library<const> = require('cartlib/world/scene_library')
local presentation<const> = require('presentation')

local intro_scene<const> = { id = 'nemesis_s.intro.presentation' }

function intro_scene.register()
	scene_library.register(intro_scene.id, {
		objects = {
			{
				member_id = 'background',
				definition_id = presentation.cover_definition_id,
				options = {
					width = 256,
					height = 192,
					color = 0xffffffff,
					order = -1,
				},
			},
			{
				member_id = 'logo',
				definition_id = presentation.sprite_definition_id,
				x = 40, y = 64,
				options = { imgid = rom.image_intro_konami_addr },
			},
		},
	})
end

return intro_scene
