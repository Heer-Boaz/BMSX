local rom<const> = require('bmsx/assets')
local scene_library<const> = require('cartlib/world/scene_library')
local scene<const> = { id = 'pietious.title' }

function scene.register()
	scene_library.register(scene.id, {
		objects = {
			{
				member_id = 'background',
				definition_id = 'pietious.sprite',
				options = {
					order = 350,
					imgid = rom.image_title_screen_addr,
					id = 'title.background',
					space_id = 'title',
				},
			},
			{
				member_id = 'sparkle',
				definition_id = 'pietious.sprite',
				x = 96, y = 71,
				options = {
					order = 351,
					imgid = rom.image_tsf4_addr,
					id = 'title.sparkle',
					space_id = 'title',
				},
			},
		},
	})
end

return scene
