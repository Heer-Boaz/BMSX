local rom<const> = require('bmsx/assets')
local scene_library<const> = require('cartlib/world/scene_library')
local presentation<const> = require('presentation')
local caption<const> = require('presentation/caption')
local curtain<const> = require('presentation/curtain')
local game_text_module<const> = require('game_text')

local game_text<const>: *game_text_record = game_text_module.game_text
local story_scene<const> = {
	id = 'nemesis_s.story.presentation',
	portrait_imgid = rom.image_story_piet2_addr,
	panels = {
		{ imgid = rom.image_story_coup_addr, text = game_text[0].story_1_text, text_y = 0 },
		{ imgid = rom.image_story_piet1_addr, text = game_text[0].story_2_text, text_y = -16 },
		{ imgid = rom.image_story_escape_addr, text = game_text[0].story_3_text, text_y = 0 },
		{ imgid = rom.image_story_boot_addr, text = game_text[0].story_4_text, text_y = 8 },
		{ imgid = rom.image_story_winterstad_addr, text = game_text[0].story_5_text, text_y = 16 },
		{ text = game_text[0].story_6_text, text_y = -16 },
		{ imgid = rom.image_story_map_addr, text = game_text[0].story_7_text, text_y = 0 },
		{ imgid = rom.image_story_metalion_addr, text = game_text[0].story_8_text, text_y = 0 },
		{ imgid = rom.image_story_pilot_addr, text = game_text[0].story_9_text, text_y = -16 },
	},
}

function story_scene.register()
	scene_library.register(story_scene.id, {
		objects = {
			{
				member_id = 'picture',
				definition_id = presentation.sprite_definition_id,
			},
			{
				member_id = 'primary_caption',
				definition_id = caption.definition_id,
				x = 0, y = 144,
				options = { order = 1 },
			},
			{
				member_id = 'secondary_caption',
				definition_id = caption.definition_id,
				x = 0, y = 136,
				options = {
					text = game_text[0].story_piet_text,
					order = 2,
				},
			},
			{
				member_id = 'curtain',
				definition_id = curtain.definition_id,
				options = {
					width = 256,
					height = 192,
					opening_bottom = 128,
					order = 3,
				},
			},
		},
	})
end

return story_scene
