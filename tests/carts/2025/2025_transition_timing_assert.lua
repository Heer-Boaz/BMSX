local registry<const> = require('cartlib/registry')
local clock<const> = require('cartlib/clock')

return {
	kind = 'integration',
	tests = {
		day_and_daypart = function(t)
			t:wait_until('title', function() return registry:get('p3.director') ~= nil end, 120)
			local director<const> = registry:get('p3.director')
			local session<const> = director.session
			local panel<const> = director.dialogue_box
			assert(not panel.owner.visible)
			t:press('KeyX', 4)
			t:wait_until('new day', function() return session.node_id == 'overgang_monday' end, 120)
			local day_start<const> = clock.milliseconds()
			t:wait_until('class', function() return session.node_id == 'klas' end, 260)
			assert(session.time.day == 1 and session.time.period == 'MORNING')
			assert(director.transition_visual.calendar.owner.visible)
			local day_ms<const> = clock.elapsed_milliseconds(day_start, clock.milliseconds())
			t:log('New day: ' .. day_ms .. ' ms')
			assert(day_ms >= 3900 and day_ms <= 4150)
			for i = 1, 2 do
				t:wait_until('page typing', function()
					return director.page_index == i and director.text_main:is_typing()
				end, 120)
				assert(panel.arrow_tick == 0, 'advance arrow during typing')
				if i == 1 then t:press('KeyC', 4) end
				t:wait_until('page ready', function()
					return panel.arrow_tick > 0 and not director.text_main:is_typing()
				end, 260)
				assert(panel.owner.visible and #director.text_prompt.text == 0)
				local tick<const> = panel.arrow_tick
				t:wait_ticks(6)
				assert(panel.arrow_tick ~= tick, 'advance arrow stopped')
				assert(director.text_main.text_component.background_color == nil)
				t:down('KeyX')
				t:wait_until('advance', function()
					return director.page_index ~= i or session.node_id ~= 'klas'
				end, 30)
				t:up('KeyX')
			end
			assert(session.node_id == 'overgang_monday_middag')
			assert(not panel.owner.visible, 'dialogue survived the scene change')
			local afternoon_start<const> = clock.milliseconds()
			t:wait_until('schoolyard', function() return session.node_id == 'schoolplein' end, 160)
			assert(session.time.day == 1 and session.time.period == 'AFTERNOON')
			local afternoon_ms<const> = clock.elapsed_milliseconds(afternoon_start, clock.milliseconds())
			t:log('Daypart: ' .. afternoon_ms .. ' ms')
			assert(afternoon_ms >= 2300 and afternoon_ms <= 2550)
		end,
	},
}
