local registry<const> = require('cartlib/registry')
local story<const> = require('story')
local atlas<const> = require('cartlib/gx/atlas')
local image<const> = require('cartlib/gx/image')

local play<const> = function(t, extended)
	t:wait_until('title', function() return registry:get('p3.director') ~= nil end, 120)
	local director<const> = registry:get('p3.director')
	local session<const> = director.session
	assert(session.node_id == 'title' and director.choice_index == 1)
	if extended then
		t:press('ArrowDown', 4)
		t:wait_until('second edition', function() return director.choice_index == 2 end, 30)
	end
	t:press('KeyX', 4)
	t:wait_until('intro', function() return session.node_id ~= 'title' end, 30)
	local visited<const> = {}
	for i = 1, 1000 do
		local id<const> = session.node_id
		local bg<const> = story[id].bg
		if bg and not visited[id] then
			assert(director.background.imgid == bg, 'wrong background at ' .. id)
			assert(atlas.resolve(image.atlas_id(bg))._allocation ~= nil, 'background evicted at ' .. id)
		end
		visited[id] = true
		if id == 'theend' then break end
		t:press('KeyC', 3)
		t:press('KeyX', 3)
	end
	assert(visited.theend, 'story stalled at ' .. session.node_id)
	assert(not director.transition_visual.calendar.owner.visible, 'calendar covered the ending')
	assert(not director.combat_director.effects.owner.visible, 'combat effects survived a skip')
	assert(visited.combat_wekker and visited.combat_spiegel and visited.huiswerk and visited.ending)
	assert(session.stats.makeup > 0 and session.stats.opdekin > 0)
	if extended then
		assert(visited.tuesday_evening_choice and visited.wednesday_evening_choice)
		assert(visited.combat_heer_later and not visited.toets)
	else
		assert(visited.toets and not visited.combat_heer_later)
		assert(not visited.tuesday_evening_choice and not visited.wednesday_evening_choice)
	end
end

return {
	kind = 'integration',
	tests = {
		classic = function(t)
			play(t, false)
		end,
		extended = function(t)
			play(t, true)
		end,
	},
}
