local theme<const> = require('theme')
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
	local previous_bg
	for i = 1, 1000 do
		local id<const> = session.node_id
		local node<const> = story[id]
		local bg<const> = node.bg
		if id == 'overgang_spiegel' then
			local target<const> = story[node.next].bg
			assert(director.background.imgid == previous_bg)
			t:wait_until('background swap', function() return director.background.imgid == target end, 100)
			assert(director.transition_visual.overlay.blend_color == theme.white, 'uncovered swap at ' .. id)
			t:wait_until('fade complete', function() return session.node_id == node.next end, 100)
			previous_bg = target
		elseif node.kind == 'fade' or node.kind == 'transition' or node.kind == 'combat' then
			previous_bg = nil
		elseif bg then
			assert(not previous_bg or previous_bg == bg, 'abrupt background change at ' .. id)
			previous_bg = bg
		end
		if bg and not visited[id] then
			assert(director.background.imgid == bg, 'wrong background at ' .. id)
			assert(atlas.resolve(image.atlas_id(bg))._allocation ~= nil, 'background evicted at ' .. id)
		end
		visited[id] = true
		if id == 'theend' then break end
		t:press('KeyC', 2)
		t:press('KeyX', 2)
	end
	assert(visited.theend, 'story stalled at ' .. session.node_id)
	t:wait_until('verdict', function() return director.verdict.owner.visible end, 30)
	t:press('KeyC', 4)
	t:press('KeyX', 4)
	assert(director.verdict.epilogue, 'could not read the verdict')
	assert(not director.dialogue_box.owner.visible, 'dialogue covered the verdict')
	assert(not director.transition_visual.calendar.owner.visible, 'calendar covered the ending')
	assert(not director.combat_director.stage.effects.owner.visible, 'combat effects survived a skip')
	assert(visited.combat_wekker and visited.combat_spiegel and visited.huiswerk and visited.ending)
	-- Rapid skips must still settle every choice and battle exactly once.
	local stats<const> = session.stats
	assert(stats.makeup == 4)
	if extended then
		assert(stats.planning == 6 and stats.rust == 4 and stats.opdekin == 4)
		assert(visited.tuesday_evening_choice and visited.wednesday_evening_choice)
		assert(visited.combat_heer_later and not visited.toets)
	else
		assert(stats.planning == 0 and stats.rust == 2 and stats.opdekin == 1)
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
