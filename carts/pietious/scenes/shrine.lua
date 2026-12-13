local rom<const> = require('bmsx/assets')
local scene_library<const> = require('cartlib/world/scene_library')
local scene<const> = { id = 'pietious.shrine' }

function scene.register()
	scene_library.register(scene.id, {
		objects = {
			{
				member_id = 'background',
				definition_id = 'pietious.sprite',
				x = 0, y = 32,
				options = {
					imgid = rom.image_shrine_inside_addr,
					id = 'shrine.background',
					space_id = 'shrine',
				},
			},
			{
				member_id = 'caption',
				definition_id = 'pietious.caption',
				x = 48, y = 72,
				options = {
					order = 1,
					id = 'shrine.caption',
					space_id = 'shrine',
				},
			},
		},
	})
end

return scene
