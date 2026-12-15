local control<const> = require('game/controls')

-- The referee cannot dismiss below this limit. Coach orders are not cards.
local minimum_outfield<const> = 6

-- d0c6: the first two records have fixed kickoff jobs. Dismiss their
-- player, NOT the kickoff job: move a surviving player's record there.
local remove<const> = function(match,player)
	local team<const> = match.teams[player.side]
	team.outfield_count = team.outfield_count - 1
	local gone=player
	if player.slot<2 and team.outfield_count>=2 then
		for i=player.side*11+3,player.side*11+10 do
			local p<const> = match.players[i]
			if not p.sent_off then gone=p;break end
		end
		player.x,player.y,player.kit=gone.x,gone.y,gone.kit;player.captain=nil
		-- d108 replaces the formation role, not the goal/foul bytes at +18/+19.
		player.role,player.lanes,player.receivers=gone.role,gone.lanes,gone.receivers
	end
	-- The vacated slot may still be playing its last protest. Exit its
	-- assignment before removing it from the field update order.
	gone.state_machines:dispatch('sent_off')
	for i=1,22 do
		local p<const> = match.players[i]
		if p.receiver==gone then p.receiver=nil end
	end
	if gone.control and team.outfield_count==0 then
		control.assign(gone.control,team.goalkeeper)
	elseif gone.control then
		for i=player.side*11+1,player.side*11+10 do
			local next<const> = match.players[i]
			if not next.control and not next.sent_off then control.assign(gone.control,next);break end
		end
	end
end

return { minimum_outfield = minimum_outfield, remove = remove }
