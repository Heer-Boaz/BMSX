local rom<const> = require('bmsx/assets')
local game<const> = require('game')
local registry<const> = require('cartlib/registry')
local world<const> = require('cartlib/world/world')
local scene_library<const> = require('cartlib/world/scene_library')
local combat_scene<const> = require('scenes/combat')
local presentation<const> = require('presentation')

return {
	kind = 'integration',
	tests = {
		scene_lifecycle = function(t)
			t:wait_until('game fixture', function() return registry:get('p3.director') ~= nil end, 120)
			local combat<const> = registry:get('p3.combat.director')
			local monster<const> = combat.stage.monster
			local old_owner<const> = monster.owner
			local director<const> = registry:get('p3.director')
			t:wait_until('title menu', function() return #director.text_prompt.text > 0 end, 30)
			local session<const> = director.session
			session.stats.planning = 7
			session.node_id = 'combat_wekker'
			director.state_machines:transition_to('/run_node')
			t:wait_until('first question', function() return combat.text_main:is_typing() end, 220)
			assert(monster.presentation_ox == -monster:source_width() / 2,
				'combat ignores the authored visual anchor')
			assert(monster.owner == old_owner and monster.attachment_ox == 208 and monster.attachment_oy == 60,
				'combat mutated its retained spatial binding or immutable attachment')
			director.state_machines:transition_to('/boot')
			assert(director.session == session and session.stats.planning == 7
				and session.node_id == 'combat_wekker', 'controller reentry reset story progress')
			assert(combat.text_main.text == combat.encounter.rounds[1].prompt and combat.text_main:is_typing(),
				'story controller cleared a question owned by the active combat')
			world.clear()
			local cleared<const> = world.request_mutation_boundary()
			t:wait_until('scene disposal', function() return cleared.reached end, 30)
			assert(registry:get('p3.combat.monster') == nil, 'clear retains old scene members')

			-- Authored placement belongs to spatial and explicit primary visual options.
			-- Text keeps its own layout inputs; these are not another object pose.
			scene_library.register('p3.test.placement', { objects = {
				{ member_id = 'monster', definition_id = presentation.sprite,
					options = { id = 'p3.test.monster', imgid = rom.image_monster_snoozer_addr, order = 205,
						attachment_affine = { 1, 0, 0, 1, 208, 60 } },
					x = 8, y = 8 },
				{ member_id = 'main', definition_id = presentation.text,
					options = { id = 'p3.test.text', attachment_affine = { 1, 0, 0, 1, 32, 96 },
						layout_rect = { left = 0, right = 256, top = 0, bottom = 64 } },
					x = 8, y = 8 },
			} })
			local edited<const> = scene_library.instantiate('p3.test.placement')
			local edited_monster<const> = edited.members.monster.sprite_component
			assert(edited_monster.owner ~= old_owner and edited_monster.owner == edited.members.monster,
				'scene admission reused the retired object or rebound its visual spatial identity')
			edited_monster:resolve_pose()
			assert(edited_monster.wox == 216 and edited_monster.woy == 68 and edited_monster.order == 205,
				'visual composition discarded authored object placement or visual order')
			local text<const> = edited.members.main
			text:set_text('Scene placement', { typed = false })
			text.text_component:resolve_pose()
			assert(text.text_component.wox == 40 and text.text_component.woy == 104
				and text.text_component.layout_rect.left == 0 and text.text_component.layout_rect.top == 0,
				'text layout absorbed or duplicated its object transform')
			edited:dispose()
			assert(registry:get('p3.test.monster') == nil and registry:get('p3.test.text') == nil,
				'scene disposal did not release identities')
			local fresh<const> = scene_library.instantiate(combat_scene.id)
			assert(fresh.members.monster.sprite_component.attachment_ox == 208
				and fresh.members.monster.sprite_component.attachment_oy == 60,
				'runtime placement mutated the authored definition')
			game.new()
			assert(registry:get('p3.director').session ~= session
				and registry:get('p3.director').session.stats.planning == 0
				and session.stats.planning == 7, 'New Game did not create independent story progress')
		end,
	},
}
