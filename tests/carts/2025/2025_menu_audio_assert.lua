local rom<const> = require('bmsx/assets')
local registry<const> = require('cartlib/registry')
local ui<const>, sfx<const> = 'ui', 'sfx'
local aem<const> = require('cartlib/aem')
local active<const>: *word = 0x08000154

local playing<const> = function(channel, address)
	local play<const> = aem.current(channel, address)
	return play and (*active & play.mask) ~= 0
end

return {
	kind = 'integration',
	setup = function(t)
		t:wait_until('director', function() return registry:get('p3.director') ~= nil end, 120)
		local d<const> = registry:get('p3.director')
		t:wait_until('title', function() return d.title_panel.owner.visible end, 30)
	end,
	tests = {
		edition = function(t)
			t:press('ArrowUp', 2)
			assert(not playing(ui))
			t:press('ArrowDown', 2)
			assert(playing(ui, rom.audio_menu_move))
			t:press('KeyX', 2)
			assert(playing(ui, rom.audio_menu_confirm))
		end,
		conversation = function(t)
			local d<const> = registry:get('p3.director')
			d.session.node_id = 'vriendin_choice'
			d.state_machines:transition_to('/run_node')
			t:wait_until('options', function() return d.text_choice.highlighted_line_index == 0 end, 180)
			t:wait_ticks(4)
			t:press('ArrowDown', 2)
			assert(playing(ui, rom.audio_menu_move))
			t:wait_until('quiet', function() return not playing(ui) end, 40)
			t:press('ArrowDown', 2)
			assert(not playing(ui))
			t:press('KeyX', 2)
			assert(playing(ui, rom.audio_menu_confirm))
		end,
		reply = function(t)
			local d<const> = registry:get('p3.director')
			d.session.node_id = 'vriendin_choice'
			d.state_machines:transition_to('/run_node')
			t:wait_until('options', function() return d.text_choice.highlighted_line_index == 0 end, 180)
			t:wait_ticks(4)
			t:press('KeyX', 2)
			t:wait_until('gain', function() return playing(ui, rom.audio_stat_ping) end, 180)
			t:wait_until('pause', function() return not playing(ui, rom.audio_stat_ping) end, 15)
			t:wait_until('loss', function() return playing(ui, rom.audio_stat_ping) end, 15)
			assert(d.session.stats.rust == 1 and d.session.stats.planning == -1)
		end,
		cancel_return = function(t)
			local d<const> = registry:get('p3.director')
			d.session.node_id = 'theend'
			d.state_machines:transition_to('/run_node')
			t:wait_until('book', function() return d.verdict.owner.visible end, 30)
			t:press('KeyC', 4)
			t:press('KeyX', 2)
			for _, key in ipairs({ 'KeyC', 'KeyX' }) do
				t:press('KeyX', 2)
				t:wait_until('question', function() return d.text_choice.highlighted_line_index == 0 end, 20)
				assert(playing(ui, rom.audio_menu_confirm))
				t:wait_ticks(4)
				t:press(key, 2)
				assert(playing(ui, rom.audio_menu_cancel))
			end
		end,
		battle = function(t)
			local d<const> = registry:get('p3.director')
			local c<const> = d.combat_director
			d.session.node_id = 'combat_wekker'
			d.state_machines:transition_to('/run_node')
			local rounds<const> = require('story').combat_wekker.rounds
			for i = 1, #rounds + 1 do
				t:wait_until('question', function() return c.text_main:is_typing() end, 220)
				t:press('KeyC', 2)
				t:wait_until('commands', function() return c.text_choice.highlighted_line_index == 0 end, 20)
				t:wait_ticks(4)
				if i == 1 then
					t:press('ArrowDown', 2)
					assert(playing(ui, rom.audio_menu_move))
				end
				t:press('KeyX', 2)
				if i > #rounds then
					assert(playing(ui, rom.audio_all_out_confirm))
				else
					assert(playing(ui, rom.audio_combat_confirm))
					local hit<const> = rounds[i].options[i == 1 and 2 or 1].outcome == 'hit'
					local strike<const> = hit and rom.audio_monster_hit or rom.audio_combat_miss
					local counter<const> = hit and rom.audio_combat_miss or rom.audio_maya_hit
					t:wait_until('strike', function() return playing(sfx, strike) end, 20)
					t:wait_until('counter', function() return playing(sfx, counter) end, 60)
				end
			end
		end,
	},
}
