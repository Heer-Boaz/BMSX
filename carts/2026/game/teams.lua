local rom<const> = require('bmsx/assets')
local base<const> = rom.bin_ic_teams_addr
-- DBFC: operator speed offset is independent of the current round.
local cpu_speed<const> = require('rules/cabinet').difficulty-1
local starting_stamina<const> = 240
local cup<const> = rom.bin_ic_cup_addr

-- DAAA writes country values; DB54/DB5C and DBD6 add or subtract
-- individual rows. The order matters on an extension and on late entry.
local country<const> = function(t)
	local raw<const>: *u8 = base+22*t.id+12
	t.tackle,t.evasion,t.walk,t.dribble=raw[0],raw[1],raw[2],raw[3]
	t.challenge,t.catch,t.duel_level=raw[4],raw[5],3
end

local adjust<const> = function(match,side,member,sign)
	local t<const> = match.teams[side]
	local row: *u8
	local speed,pace,duel,bonus
	if member then
		row=cup+40+7*member
		speed,duel=row[2]*sign,row[5]*sign
		pace,bonus=speed,sign==1 and row[6] or 0
		t.ref_bonus=t.ref_bonus+sign*row[3]
	else
		-- DBE6 bounds only the five-byte CPU tuning row, not the match level.
		row=cup+96+5*math.min(32,match.difficulty&65535)
		speed=sign*(((row[2]~128)-128)+cpu_speed)
		pace,duel,bonus=speed >>> 1,0,0
	end
	local evasion<const> = sign*row[1]
	t.tackle,t.evasion=(t.tackle+sign*row[0])&255,(t.evasion+evasion)&255
	t.walk,t.dribble=(t.walk+speed)&255,(t.dribble+speed)&255
	t.challenge,t.catch=(t.challenge+sign*row[3])&255,(t.catch+sign*row[4])&255
	t.duel_level=(t.duel_level+duel)&255
	for i=side*11+1,side*11+10 do
		local player<const> = match.players[i]
		player.walk,player.dribble=player.walk+speed,player.dribble+speed
		player.challenge_skill,player.stamina=t.challenge,player.stamina+bonus
	end
	local keeper<const> = t.goalkeeper
	keeper.walk=keeper.walk+pace
	keeper.catch_skill=(keeper.catch_skill+evasion)&255
	keeper.lag=(keeper.lag+duel)&255
end

-- 3D1C precedes the removal of both captain rows. For a paying
-- captain DB54 and DB5C cancel except for the fresh stamina award.
local renew<const> = function(match,paid)
	for side=0,1 do
		local team<const> = match.teams[side]
		country(team)
		local seat<const> = team.first
		local row<const>: *u8 = cup+40+7*seat.member
		local stamina<const> = starting_stamina+(paid&(1<<seat.port)~=0 and row[6] or 0)
		for index=side*11+1,side*11+10 do
			local runner<const> = match.players[index]
			runner.walk,runner.dribble,runner.stamina=team.walk,team.dribble,stamina
			runner.challenge_skill=team.challenge
			if runner.face=='exhausted' then runner:reset_face() end
		end
		local keeper<const> = team.goalkeeper
		keeper.walk,keeper.catch_skill,keeper.lag=team.walk-5,team.evasion,team.duel_level
	end
end

local select<const> = function(id,side)
	local record<const>: *u16 = base+22*id
	local raw<const>: *u8 = base+22*id+12
	local t<const> = {ref_bonus=0,count=0,turn=0,fouls=0,outfield_count=10,id=id,formation=base+record[side],reverse=base+record[1-side],
		lanes=base+record[2],receivers=base+record[3],attack=record[4],defend=record[5],coach=raw[7],carry_role_limit=record[10]}
	country(t)
	return t
end
return {select=select,renew=renew,adjust=adjust,starting_stamina=starting_stamina}
