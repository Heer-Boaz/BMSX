local game_text<const> = require('game_text')
local theme<const> = require('theme')
local box<const> = require('dialogue_box')
local title<const> = require('title')
local verdict<const> = require('verdict')
local scene_library<const> = require('cartlib/world/scene_library')
local presentation<const> = require('presentation')

local scene<const> = { id = 'p3.dialogue.scene' }

function scene.register()
	scene_library.register(scene.id, {
		objects = {
			{
				member_id = 'skip', definition_id = presentation.graphic,
				options = { id = 'p3.skip', visible = false, order = 1101, draw = game_text.draw_skip },
			},
			{
				member_id = 'title', definition_id = presentation.graphic,
				options = { id = 'p3.title', visible = false, order = 840, draw = title.draw },
			},
			{
				member_id = 'box', definition_id = presentation.graphic,
				options = { id = 'p3.dialogue.box', visible = false, order = 990, draw = box.draw },
			},
			{
				member_id = 'verdict', definition_id = presentation.graphic,
				options = { id = 'p3.verdict', visible = false, order = 850, draw = verdict.draw },
			},
			{
				member_id = 'background', definition_id = presentation.surface,
				options = {
					visible = false,
					id = 'p3.bg',
				},
			},
			{
				member_id = 'main', definition_id = presentation.text,
				options = {
					blank_lines = 1,
					layout_rect = { left = 0, right = 270, top = 0, bottom = 64 },
					order = 1000,
					attachment_affine = { 1, 0, 0, 1, 25, 94 },
					id = 'p3.text.main',
				},
			},
			{
				member_id = 'choice', definition_id = presentation.text,
				options = {
					blank_lines = 1,
					highlight_bg_color = theme.blue,
					highlight_move_enabled = true,
					highlight_pulse_enabled = true,
					layout_rect = { left = 0, right = 256, top = 0, bottom = 64 },
					order = 1001,
					attachment_affine = { 1, 0, 0, 1, 32, 148 },
					id = 'p3.text.choice',
				},
			},
			{
				member_id = 'prompt', definition_id = presentation.text,
				options = {
					blank_lines = 1,
					layout_rect = { left = 0, right = 256, top = 0, bottom = 16 },
					order = 1002,
					attachment_affine = { 1, 0, 0, 1, 32, 224 },
					id = 'p3.text.prompt',
				},
			},
		},
	})
end

return scene
