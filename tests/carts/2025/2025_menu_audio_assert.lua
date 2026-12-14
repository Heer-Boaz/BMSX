local rom<const> = require('bmsx/assets')
local registry<const> = require('cartlib/registry')
local ui<const> = require('cartlib/aem/program').ui
local slot<const>: *word = 0x08000148
local source<const>: *word = 0x0800018c
local active<const>: *word = 0x08000190

local playing<const> = function(address)
	*slot = ui
	return (*active & (1 << ui)) ~= 0 and *source == address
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
			assert((*active & (1 << ui)) == 0)
			t:press('ArrowDown', 2)
			assert(playing(rom.audio_menu_move_addr))
			t:press('KeyX', 2)
			assert(playing(rom.audio_menu_confirm_addr))
		end,
		conversation = function(t)
			local d<const> = registry:get('p3.director')
			d.session.node_id = 'vriendin_choice'
			d.state_machines:transition_to('/run_node')
			t:wait_until('options', function() return d.text_choice.highlighted_line_index == 0 end, 180)
			t:wait_ticks(4)
			t:press('ArrowDown', 2)
			assert(playing(rom.audio_menu_move_addr))
			t:wait_until('quiet', function() return (*active & (1 << ui)) == 0 end, 40)
			t:press('ArrowDown', 2)
			assert((*active & (1 << ui)) == 0)
			t:press('KeyX', 2)
			assert(playing(rom.audio_menu_confirm_addr))
		end,
		battle = function(t)
			local d<const> = registry:get('p3.director')
			local c<const> = d.combat_director
			d.session.node_id = 'combat_wekker'
			d.state_machines:transition_to('/run_node')
			for i = 1, #require('story').combat_wekker.rounds + 1 do
				t:wait_until('question', function() return c.text_main:is_typing() end, 220)
				t:press('KeyC', 2)
				t:wait_until('commands', function() return c.text_choice.highlighted_line_index == 0 end, 20)
				t:wait_ticks(4)
				if i == 1 then
					t:press('ArrowDown', 2)
					assert(playing(rom.audio_menu_move_addr))
				end
				t:press('KeyX', 2)
				assert(playing(rom.audio_combat_confirm_addr))
			end
		end,
	},
}
