local rom<const> = require('bmsx/assets')
local scene_library<const> = require('cartlib/world/scene_library')
local game_text_module<const> = require('game_text')
local game_text<const>: *game_text_record = game_text_module.game_text
local scene<const> = { id = 'pietious.end_demo' }

function scene.register()
	scene_library.register(scene.id, {
		objects = {
			{
				member_id = 'background',
				definition_id = 'pietious.sprite',
				options = {
					imgid = rom.image_end_demo_addr,
					id = 'end_demo.background',
					space_id = 'end_demo',
				},
			},
			{
				member_id = 'cover',
				definition_id = 'pietious.rectangle',
				x = 0, y = 176,
				options = {
					order = 1,
					width = 256,
					height = 8,
					color = 0xff000000,
					id = 'end_demo.cover',
					space_id = 'end_demo',
				},
			},
			{
				member_id = 'caption',
				definition_id = 'pietious.caption',
				x = 0, y = 176,
				options = {
					order = 2,
					text = game_text[0].end_demo_message,
					id = 'end_demo.caption',
					space_id = 'end_demo',
				},
			},
		},
	})
end

return scene
