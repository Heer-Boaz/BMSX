local duet<const> = require('actors/celebration/duet')

-- Assign roles before anyone rolls a movement variation. A queued
-- player still finishes the contact action occupying his field slot.
local role<const> = function(player,match)
	local routine<const> = match.restart.routine
	if player.side ~= match.score.side then
		if player ~= match.owner and routine.defenders then return routine.defenders end
		return '/defeated'
	end
	if player == match.owner then return '/lead' end
	if player == match.restart.partner then return '/partner' end
	if routine.quartet and player.role % 3 == 0 then return '/quartet/member' end
	return routine.support
end

local cast<const> = function(match)
	local group<const>,score<const> = match.restart,match.score
	group.active=true
	group.barrier=group.routine.quartet and -1 or 0
	if group.routine.duet then
		group.partner=duet.choose_partner(match)
	end
	for index=1,22 do
		local player<const> = match.players[index]
		if player.is_goalkeeper and player.side~=score.side then
			-- 12eb0 retains the stripped keeper on the pitch until play resumes.
			player.state_machines:dispatch('conceded')
		elseif not player.sent_off and (not player.is_goalkeeper or player==match.owner) then
			if not player.celebration then
				player.celebration = { director = player.state_machines:get_machine('celebration') }
			end
			local part<const> = player.celebration
			part.sign=player.side==0 and 1 or -1
			part.role=role(player,match)
			group.pending=group.pending+1
		end
	end
	if not score.own_goal then match.owner.state_machines:dispatch('perform') end
end

-- 104C0–104F2: order 20 replaces the scoring outfield's current actions
-- under the wipe. A player already home rejoins the formation barrier.
local return_from_replay<const> = function(match)
	local group<const> = match.restart
	group.straight_return = false
	local first<const> = match.owner.side * 11 + 1
	for index = first, first + 9 do
		local player<const> = match.players[index]
		if not player.sent_off then
			local part<const> = player.celebration
			if not part.role and not part.director.active_frame_work then group.pending = group.pending + 1 end
			part.role = nil
			player.y = math.min(player.y, 0x1980)
			player.z, player.draw_z, player.layer2, player.layer3 = 0, 0, 0, 0
			part.director:transition_to(player == match.owner and '/release' or '/home')
		end
	end
end

return {cast=cast, return_from_replay=return_from_replay}
