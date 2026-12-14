local timing<const> = require('bmsx/assets').data_transition_config
local calendar<const> = require('calendar')
local scene_library<const> = require('cartlib/world/scene_library')
local presentation<const> = require('presentation')

local scene<const> = { id = 'p3.transition.scene' }

function scene.register()
	scene_library.register(scene.id, {
		objects = {
			{
				member_id = 'overlay', definition_id = presentation.overlay,
				options = {
					visible = false,
					color = 0,
					blend_color = 0,
					blend_mode = 0,
					width = 320,
					height = 240,
					order = 851,
				},
			},
			{
				member_id = 'upper', definition_id = presentation.rectangle,
				options = {
					visible = false,
					color = 0,
					width = 320 * 1.15,
					height = 240 * 0.22,
					order = 852,
					attachment_affine = { 1, 0, 0, 1, -24, 28.8 },
					palette_key = 'panel_primary',
					enter_x = -320 * 1.2,
					exit_x = 320,
					delay = 0,
				},
			},
			{
				member_id = 'middle', definition_id = presentation.rectangle,
				options = {
					visible = false,
					color = 0,
					width = 320 * 1.3,
					height = 240 * 0.2,
					order = 853,
					attachment_affine = { 1, 0, 0, 1, -48, 100.8 },
					palette_key = 'panel_secondary',
					enter_x = 320,
					exit_x = -320 * 1.3,
					delay = timing.transition_panel_gap_frames,
				},
			},
			{
				member_id = 'lower', definition_id = presentation.rectangle,
				options = {
					visible = false,
					color = 0,
					width = 320 * 0.55,
					height = 240 * 0.14,
					order = 854,
					attachment_affine = { 1, 0, 0, 1, 72, 163.2 },
					palette_key = 'panel_primary',
					enter_x = -320 * 0.55,
					exit_x = 320 * 1.1,
					delay = timing.overgang_fade_out_frames - 1 - timing.transition_panel_in_frames,
				},
			},
			{
				member_id = 'accent', definition_id = presentation.rectangle,
				options = {
					visible = false,
					color = 0,
					width = 320 * 0.7,
					height = 16 * 1.1,
					order = 855,
					attachment_affine = { 1, 0, 0, 1, 48, 87.2 },
					enter_x = 320,
					exit_x = -320 * 0.3,
					palette_key = 'accent',
					delay = timing.overgang_fade_out_frames - 1 - timing.transition_accent_in_frames,
				},
			},
			{
				member_id = 'calendar', definition_id = presentation.graphic,
				options = {
					id = 'p3.calendar', visible = false, order = 1100,
					draw = calendar.draw,
				},
			},
		},
	})
end

return scene
