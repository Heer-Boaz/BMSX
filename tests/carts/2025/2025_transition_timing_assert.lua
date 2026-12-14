local registry<const> = require('cartlib/registry')
local clock<const> = require('cartlib/clock')

return {
	kind = 'integration',
	tests = {
		title_scroll_and_new_day = function(t)
			t:wait_until('director', function() return registry:get('p3.director') ~= nil end, 120)
			local d<const> = registry:get('p3.director')
			local panel<const> = d.title_panel
			t:wait_until('title', function() return panel.owner.visible end, 30)
			local start<const> = clock.milliseconds()
			t:press('ArrowDown', 2)
			t:wait_until('scrolling', function() return panel.offset > 0 and panel.offset < panel.target end, 10)
			t:wait_until('extended', function() return panel.offset == panel.target end, 30)
			local elapsed<const> = clock.elapsed_milliseconds(start, clock.milliseconds())
			t:log('Title slide: ' .. elapsed .. ' ms')
			assert(elapsed >= 300 and elapsed <= 420)
			t:press('ArrowUp', 2)
			t:wait_until('returning', function() return panel.offset > panel.target end, 10)
			t:press('ArrowDown', 2)
			assert(panel.offset > 0 and panel.offset < panel.target, 'reversal jumped to an endpoint')
			t:press('KeyX', 2)
			assert(d.session.edition == 'extended' and not panel.owner.visible)
			t:wait_until('story', function() return d.session.node_id == 'overgang_monday' end, 120)
			local day_start<const> = clock.milliseconds()
			t:wait_until('class', function() return d.session.node_id == 'klas' end, 260)
			assert(d.session.time.day == 1 and d.session.time.period == 'MORNING')
			assert(d.transition_visual.calendar.owner.visible)
			local day_ms<const> = clock.elapsed_milliseconds(day_start, clock.milliseconds())
			t:log('New day: ' .. day_ms .. ' ms')
			assert(day_ms >= 3900 and day_ms <= 4150)
		end,
		choice_during_motion = function(t)
			t:wait_until('director', function() return registry:get('p3.director') ~= nil end, 120)
			local d<const> = registry:get('p3.director')
			t:wait_until('title menu', function() return #d.text_prompt.text > 0 end, 30)
			local session<const> = d.session
			session.node_id = 'tuesday_evening_choice'
			d.state_machines:transition_to('/run_node')
			local panel<const> = d.dialogue_box
			t:wait_until('opening', function() return panel.owner.visible and panel.offset > 0 end, 20)
			t:press('KeyX', 2)
			assert(session.stats.planning == 0 and d.text_choice.highlighted_line_index == nil)
			t:press('KeyC', 2)
			t:wait_until('selectable', function() return d.text_choice.highlighted_line_index == 0 end, 20)
			assert(panel.offset == 0 and panel.arrow_y == nil)
			t:press('ArrowDown', 2)
			t:wait_until('second option', function() return d.choice_index == 2 end, 20)
			t:press('KeyX', 2)
			t:wait_until('closing', function() return panel.offset > 0 end, 20)
			t:press('KeyX', 2)
			t:wait_until('reply', function() return session.node_id == '__inline_dialogue' end, 30)
			assert(session.stats.rust == 2 and session.stats.planning == -1)
			assert(d.text_choice.highlighted_line_index == nil and #d.text_choice.text == 0)
			t:press('KeyC', 2)
			t:wait_until('reply ready', function() return panel.arrow_y ~= nil end, 30)
			assert(d.page_index == 1 and panel.offset == 0)
		end,
		dialogue_and_daypart = function(t)
			t:wait_until('title', function() return registry:get('p3.director') ~= nil end, 120)
			local director<const> = registry:get('p3.director')
			local session<const> = director.session
			local panel<const> = director.dialogue_box
			assert(not panel.owner.visible)
			t:press('KeyX', 4)
			t:wait_until('new day', function() return session.node_id == 'overgang_monday' end, 120)
			t:press('KeyC', 2)
			t:wait_until('class', function() return session.node_id == 'klas' end, 30)
			assert(session.time.day == 1 and session.time.period == 'MORNING')
			for i = 1, 2 do
				t:wait_until('page typing', function()
					return director.page_index == i and director.text_main:is_typing()
				end, 120)
				assert(panel.arrow_y == nil, 'advance arrow during typing')
				if i == 1 then t:press('KeyC', 4) end
				t:wait_until('page ready', function()
					return panel.arrow_y ~= nil and not director.text_main:is_typing()
				end, 260)
				assert(panel.owner.visible and #director.text_prompt.text == 0)
				local initial_y<const> = panel.arrow_y
				t:wait_ticks(10)
				assert(panel.arrow_y ~= initial_y, 'advance arrow stopped')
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
