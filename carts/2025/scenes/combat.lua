local rom<const> = require('bmsx/assets')
local results<const> = require('results')
local scene_library<const> = require('cartlib/world/scene_library')
local presentation<const> = require('presentation')

local scene<const> = { id = 'p3.combat.scene' }

function scene.register()
	scene_library.register(scene.id, {
		objects = {
			{
				member_id = 'monster', definition_id = presentation.sprite,
				options = {
					imgid = rom.image_monster_snoozer_addr,
					visible = false,
					order = 200,
					attachment_affine = { 1, 0, 0, 1, 208, 60 },
					id = 'p3.combat.monster',
				},
			},
			{
				member_id = 'maya_a', definition_id = presentation.sprite,
				options = {
					imgid = rom.image_maya_a_addr,
					visible = false,
					order = 300,
					attachment_affine = { 1, 0, 0, 1, 0, 240 },
					id = 'p3.combat.maya_a',
				},
			},
			{
				member_id = 'maya_b', definition_id = presentation.sprite,
				options = {
					imgid = rom.image_maya_b_addr,
					visible = false,
					order = 300,
					attachment_affine = { 1, 0, 0, 1, 320, 240 },
					id = 'p3.combat.maya_b',
				},
			},
			{
				member_id = 'all_out', definition_id = presentation.surface,
				options = {
					imgid = rom.image_all_out_addr,
					visible = false,
					order = 800,
					id = 'p3.combat.all_out',
				},
			},
			{
				member_id = 'portrait', definition_id = presentation.sprite,
				options = {
					imgid = rom.image_maya_v_s_addr,
					visible = false,
					order = 750,
					attachment_affine = { 1, 0, 0, 1, 25, 240 },
					id = 'p3.combat.all_out_portrait',
				},
			},
			{
				member_id = 'effects', definition_id = presentation.graphic,
				options = { id = 'p3.combat.effects', visible = false, order = 810 },
			},
			{
				member_id = 'results', definition_id = presentation.graphic,
				options = {
					id = 'p3.combat.results', visible = false, order = 850,
					draw = results.draw,
				},
			},
		},
	})
end

return scene
