local registry<const> = require('cartlib/registry')

return {
	kind = 'integration',
	tests = {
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
					if round == 3 then t:press('ArrowDown', 2) end
					t:press('KeyC', 2)
					t:wait_until('choice', function() return combat.text_choice.highlighted_line_index ~= nil end, 12)
					assert(combat.text_prompt.visible)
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
