local rom<const> = require('bmsx/assets')
local theme<const> = require('theme')
local registry<const> = require('cartlib/registry')
local clock<const> = require('cartlib/clock')

return {
	kind = 'integration',
	setup = function(t)
		t:wait_until('controllers', function() return registry:get('p3.director') ~= nil end, 120)
		local director<const> = registry:get('p3.director')
		t:wait_until('title menu', function() return #director.text_prompt.text > 0 end, 30)
		local combat<const> = registry:get('p3.combat.director')
		local states<const> = combat.state_machines
		local prompt<const> = states:bind_state_path('/combat_all_out_prompt')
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
		assert(combat.stage.all_out_portrait.owner.visible and not combat.stage.maya_a.owner.visible,
			'finish portrait must replace the battle pose')
	end,
	tests = {
		skip_results = function(t)
			local director<const> = registry:get('p3.director')
			local combat<const> = director.combat_director
			local panel<const> = combat.stage.results
			local stats<const> = director.session.stats
			t:press('KeyX', 2)
			t:wait_until('attack visible', function() return combat.stage.all_out.owner.visible end, 20)
			for i = 1, 3 do
				t:press('KeyC', 2)
				t:wait_ticks(2)
			end
			t:wait_until('results entering', function() return panel.owner.visible end, 20)
			t:press('KeyC', 2)
			t:wait_ticks(6)
			assert(panel.owner.visible and panel.open == 1 and stats.makeup == 0)
			t:press('KeyX', 2)
			t:press('KeyC', 2)
			t:wait_until('results hidden', function() return not panel.owner.visible end, 10)
			t:press('KeyC', 2)
			t:wait_until('reply', function() return director.dialogue_box.owner.visible end, 12)
			assert(director.session.node_id == 'after_combat_wekker')
			assert(stats.rust == 1 and stats.planning == 1 and stats.makeup == 1 and stats.opdekin == 0)
			assert(not combat.stage.maya_b.owner.visible and not combat.stage.effects.owner.visible)
		end,
		combat_finale = function(t)
			local director<const> = registry:get('p3.director')
			local combat<const> = director.combat_director
			local states<const> = combat.state_machines
			local results<const> = states:bind_state_path('/combat_results')
			local gains = 0
			combat:on({
				event = 'combat.stat.up',
				handler = function() gains = gains + 1 end,
			})
			t:down('KeyX')
			t:wait_until('attack visible', function() return combat.stage.all_out.owner.visible end, 20)
			local attack_start<const> = clock.milliseconds()
			t:up('KeyX')
			t:wait_until('attack finished', function() return not combat.stage.all_out.owner.visible end, 180)
			local attack_ms<const> = clock.elapsed_milliseconds(attack_start, clock.milliseconds())
			t:log('All-out: ' .. attack_ms .. ' ms')
			assert(attack_ms >= 2200 and attack_ms <= 2600)
			assert(not combat.stage.effects.owner.visible, 'attack effects survived the attack')
			local focus_start<const> = clock.milliseconds()
			t:wait_until('victory pose', function() return combat.stage.maya_b.owner.visible end, 100)
			local victory_start<const> = clock.milliseconds()
			local focus_ms<const> = clock.elapsed_milliseconds(focus_start, victory_start)
			t:log('Monster defeat: ' .. focus_ms .. ' ms')
			assert(focus_ms >= 1100 and focus_ms <= 1300 and not combat.stage.monster.owner.visible)
			t:wait_until('results visible', function() return combat.stage.results.owner.visible end, 100)
			local slide_start<const> = clock.milliseconds()
			local victory_ms<const> = clock.elapsed_milliseconds(victory_start, slide_start)
			t:log('Victory: ' .. victory_ms .. ' ms')
			assert(victory_ms >= 1900 and victory_ms <= 2100)
			t:wait_until('results ready', function() return states:matches_state(results) end, 100)
			local stats<const> = director.session.stats
			assert(stats.rust == 0 and stats.planning == 0 and stats.makeup == 0, 'reward applied before confirmation')
			assert(gains == 3, 'each positive reward should chime once')
			local slide_ms<const> = clock.elapsed_milliseconds(slide_start, clock.milliseconds())
			t:log('Results entrance: ' .. slide_ms .. ' ms')
			assert(slide_ms >= 500 and slide_ms <= 700)
			t:wait_ticks(30)
			assert(states:matches_state(results), 'results must wait for confirmation')
			t:down('KeyX')
			t:wait_until('leaving results', function() return not states:matches_state(results) end, 20)
			local exit_start<const> = clock.milliseconds()
			t:up('KeyX')
			t:wait_until('results hidden', function() return not combat.stage.results.owner.visible end, 40)
			local exit_ms<const> = clock.elapsed_milliseconds(exit_start, clock.milliseconds())
			t:log('Results exit: ' .. exit_ms .. ' ms')
			assert(exit_ms >= 300 and exit_ms <= 500)
			t:wait_until('back to story', function() return director.dialogue_box.owner.visible end, 80)
			assert(director.session.node_id == 'after_combat_wekker')
			assert(director.background.imgid == rom.image_ochtendpijn_addr and director.background.color == theme.white)
			assert(stats.rust == 1 and stats.planning == 1 and stats.makeup == 1 and stats.opdekin == 0)
			assert(gains == 3 and not combat.stage.maya_b.owner.visible)
		end,
	},
}
