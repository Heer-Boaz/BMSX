local registry<const> = require('cartlib/registry')
local clock<const> = require('cartlib/clock')

return {
	kind = 'integration',
	tests = {
		combat_finale = function(t)
			t:wait_until('controllers', function() return registry:get('p3.director') ~= nil end, 120)
			local director<const> = registry:get('p3.director')
			local combat<const> = registry:get('p3.combat.director')
			local states<const> = combat.state_machines
			local prompt<const> = states:bind_state_path('/combat_all_out_prompt')
			local results<const> = states:bind_state_path('/combat_results')
			director.session.node_id = 'combat_wekker'
			director.state_machines:transition_to('/combat_wait')
			combat:start_combat('combat_wekker', true)
			for i = 1, 150 do
				if states:matches_state(prompt) then break end
				t:press('KeyX', 4)
				t:wait_ticks(4)
			end
			assert(states:matches_state(prompt))
			t:wait_until('attack ready', function() return not combat.text_main:is_typing() end, 150)
			t:down('KeyX')
			t:wait_until('attack visible', function() return combat.all_out.owner.visible end, 20)
			local attack_start<const> = clock.milliseconds()
			t:up('KeyX')
			t:wait_until('attack finished', function() return not combat.all_out.owner.visible end, 180)
			local attack_ms<const> = clock.elapsed_milliseconds(attack_start, clock.milliseconds())
			t:log('All-out: ' .. attack_ms .. ' ms')
			assert(attack_ms >= 2200 and attack_ms <= 2600)
			t:wait_until('results visible', function() return combat.combat_results_visual.owner.visible end, 100)
			local slide_start<const> = clock.milliseconds()
			t:wait_until('results ready', function() return states:matches_state(results) end, 100)
			local slide_ms<const> = clock.elapsed_milliseconds(slide_start, clock.milliseconds())
			t:log('Results entrance: ' .. slide_ms .. ' ms')
			assert(slide_ms >= 1050 and slide_ms <= 1350)
			t:wait_ticks(30)
			assert(states:matches_state(results), 'results must wait for confirmation')
		end,
	},
}
