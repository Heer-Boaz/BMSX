local registry<const> = require('cartlib/registry')

local play<const> = function(t, extended)
	t:wait_until('director', function() return registry:get('p3.director') ~= nil end, 120)
	local director<const> = registry:get('p3.director')
	local session<const> = director.session
	local choices<const> = director.text_choice
	t:wait_until('title', function() return #director.text_prompt.text > 0 end, 30)
	if extended then t:press('ArrowDown', 2) end
	t:press('KeyX', 2)
	assert(session.edition == (extended and 'extended' or 'classic'))

	local advance<const> = function(destination)
		for i = 1, 200 do
			if session.node_id == destination then return end
			t:press('KeyC', 2)
			if session.node_id == destination then return end
			t:press('KeyX', 2)
		end
		error('Story stalled at ' .. session.node_id)
	end

	advance('vriendin_choice')
	t:wait_until('friend', function() return choices.highlighted_line_index ~= nil end, 180)
	-- The first input sample after the highlight is prepared precedes its display.
	t:down('ArrowDown')
	t:wait_ticks(6)
	assert(director.choice_index == 1 and choices.highlighted_line_index == 0,
		'friend accepted navigation before the first highlighted frame')
	t:up('ArrowDown')
	t:wait_ticks(2)
	t:press('ArrowDown', 2)
	assert(director.choice_index == 2)
	t:press('KeyX', 2)
	if extended then
		advance('monday_evening_choice')
		t:wait_until('evening', function() return choices.highlighted_line_index ~= nil end, 180)
		t:wait_ticks(4)
		t:press('ArrowDown', 2)
		t:press('KeyX', 2)
	end
	advance('monday_gamen')
	advance('igor_choice')
	assert(session.stats.rust == (extended and 2 or 1) and session.stats.planning == 0)
	assert(choices.highlighted_line_index == nil)
	t:down('ArrowDown')
	if extended then t:press('KeyC', 2) end
	t:wait_until('dream', function() return choices.highlighted_line_index ~= nil end, 180)
	t:wait_ticks(4)
	assert(director.choice_index == 1 and choices.highlighted_line_index == 0)
	t:up('ArrowDown')
	t:press('KeyX', 2)
	t:wait_until('answer', function() return session.node_id == '__inline_dialogue' end, 30)
	assert(session.stats.opdekin == 1 and session.stats.makeup == 0)
end

return {
	kind = 'integration',
	tests = {
		classic = function(t) play(t, false) end,
		extended_skip_prompt = function(t) play(t, true) end,
	},
}
