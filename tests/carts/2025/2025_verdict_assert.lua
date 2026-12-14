local registry<const> = require('cartlib/registry')

local judge<const> = function(t, planning, rank, skip)
	t:wait_until('title', function() return registry:get('p3.director') ~= nil end, 120)
	local director<const> = registry:get('p3.director')
	t:wait_until('title menu', function() return #director.text_prompt.text > 0 end, 30)
	local session<const> = director.session
	session.stats.planning = planning
	session.stats.opdekin = -1
	session.stats.rust = 2
	session.stats.makeup = 1
	session.node_id = 'theend'
	director.state_machines:transition_to('/run_node')
	local book<const> = director.verdict
	t:wait_until('book', function() return book.owner.visible end, 30)
	assert(book.rank == rank)
	if skip then
		t:press('KeyC', 4)
	else
		t:wait_ticks(50)
		t:press('KeyX', 4)
		assert(not book.epilogue)
	end
	t:wait_until('seal', function() return book.frame == 105 end, skip and 12 or 230)
	t:wait_ticks(3)
	t:press('KeyX', 4)
	assert(book.epilogue and book.owner.visible)
	assert(session.stats.planning == planning and session.stats.opdekin == -1)
	t:press('KeyX', 2)
	t:wait_until('back to title', function() return director.title_panel.owner.visible end, 30)
	assert(not book.owner.visible and not director.transition_visual.calendar.owner.visible)
	assert(director.choice_index == 1 and director.session.time == nil)
	local stats<const> = director.session.stats
	assert(stats.planning == 0 and stats.rust == 0 and stats.opdekin == 0 and stats.makeup == 0)
	t:press('ArrowDown', 2)
	t:press('KeyX', 2)
	assert(director.session.edition == 'extended' and not director.title_panel.owner.visible)
end

return {
	kind = 'integration',
	tests = {
		low = function(t) judge(t,-1,'C',true) end,
		middle = function(t) judge(t,0,'B',true) end,
		middle_upper = function(t) judge(t,3,'B',true) end,
		high = function(t) judge(t,4,'A',false) end,
	},
}
