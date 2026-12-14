local registry<const> = require('cartlib/registry')

return {
	kind = 'integration',
	tests = {
		active_encounter_owns_round = function(t)
			t:wait_until('director', function() return registry:get('p3.director') ~= nil end, 120)
			local director<const> = registry:get('p3.director')
			t:wait_until('title menu', function() return #director.text_prompt.text > 0 end, 30)
			local combat<const> = director.combat_director
			local starts = 0
			combat:on({ event = 'combat.start', handler = function() starts = starts + 1 end })
			director.session.node_id = 'combat_wekker'
			director.state_machines:transition_to('/run_node')
			t:wait_until('first question', function() return combat.text_main:is_typing() end, 220)
			local encounter<const> = combat.encounter
			t:press('ArrowDown', 2)
			assert(combat.choice_index == 1, 'navigation during question typing')
			t:press('KeyC', 2)
			t:wait_until('first answer', function() return combat.text_choice.highlighted_line_index == 0 end, 12)
			t:wait_ticks(4)
			t:press('ArrowDown', 2)
			t:wait_until('second answer', function() return combat.text_choice.highlighted_line_index == 1 end, 12)
			t:press('KeyX', 2)
			local slash<const> = combat.stage.slash_visual
			t:wait_until('strike', function() return slash.draw ~= nil end, 24)
			t:press('KeyC', 2)
			t:wait_until('next question', function() return combat.text_main:is_typing() end, 120)
			combat:start_combat('combat_spiegel', true)
			t:wait_ticks(4)
			assert(combat.encounter == encounter and combat.stage.monster.imgid == encounter.monster_imgid,
				'busy director switched encounter without switching stage')
			assert(starts == 1 and combat.combat_round_index == 2 and combat.combat_points == 1)
			assert(combat.text_main.text == encounter.rounds[2].prompt)
			assert(slash.draw == nil, 'skipped strike left its draw function active')
		end,
		round_input_and_reentry = function(t)
			t:wait_until('director', function() return registry:get('p3.director') ~= nil end, 120)
			local director<const> = registry:get('p3.director')
			t:wait_until('title menu', function() return #director.text_prompt.text > 0 end, 30)
			local combat<const> = director.combat_director
			local monster<const> = combat.stage.monster
			local first_direction
			for encounter = 1, 2 do
				director.session.node_id = 'combat_wekker'
				director.state_machines:transition_to('/run_node')
				-- Three dodges leave the direction reversed if it leaks into the next fight.
				for round = 1, 3 do
					t:wait_until('round question', function() return combat.text_main:is_typing() end, 220)
					assert(not combat.text_prompt.visible)
					local origin<const> = monster.presentation_ox
					t:press('KeyX', 2)
					assert(combat.text_main:is_typing() and combat.text_choice.highlighted_line_index == nil)
					t:down('ArrowDown')
					t:press('KeyC', 2)
					t:wait_until('choice', function() return combat.text_choice.highlighted_line_index ~= nil end, 12)
					t:wait_ticks(4)
					assert(combat.text_prompt.visible and combat.text_choice.highlighted_line_index == 0)
					t:up('ArrowDown')
					t:wait_ticks(2)
					if round == 3 then t:press('ArrowDown', 2) end
					assert(combat.text_choice.highlighted_line_index == (round == 3 and 1 or 0))
					t:press('KeyX', 2)
					t:wait_ticks(10)
					local offset<const> = monster.presentation_ox - origin
					if encounter == 1 and round == 1 then first_direction = offset end
					assert(offset ~= 0 and (offset * first_direction > 0) == (round ~= 2),
						'dodges should alternate within a fight and restart at the next encounter')
					if encounter == 2 then return end
				end
				for i = 1, 80 do
					if director.dialogue_box.owner.visible then break end
					t:press('KeyC', 2)
					t:press('KeyX', 2)
				end
				assert(director.session.node_id == 'after_combat_wekker')
				assert(director.session.stats.makeup == 2 and director.session.stats.planning == 0)
			end
		end,
	},
}
