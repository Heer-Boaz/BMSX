local rom<const> = require('bmsx/assets')
local base<const> = rom.bin_ic_teams_addr
-- DBFC: operator speed offset is independent of the current round.
local cpu_speed<const> = require('rules/cabinet').difficulty-1
local starting_stamina<const> = 240
local cup<const> = rom.bin_ic_cup_addr

-- daaa / db54 / db5c: replace CPU tuning with the sum of the admitted
-- member rows. Recompute only when the roster changes, never per actor tick.
local tune<const> = function(t,first,second,difficulty)
	local stamina=starting_stamina
	local raw<const>: *u8 = base+22*t.id+12
	local tackle,evasion,speed,challenge,catch,duel=0,0,0,0,0,0
	if first then
		local row<const>: *u8 = cup+40+7*first.member
		stamina=stamina+row[6]
		tackle,evasion=row[0],row[1]
		speed,challenge,catch,duel=row[2],row[3],row[4],row[5]
		if second then
			local other<const>: *u8 = cup+40+7*second.member
			stamina=stamina+other[6]
			tackle,evasion=tackle+other[0],evasion+other[1]
			speed=speed+other[2];challenge=challenge+other[3];catch=catch+other[4];duel=duel+other[5]
		end
	else
		local cpu<const>: *u8 = cup+96+5*difficulty
		tackle,evasion=cpu[0],cpu[1]
		speed,challenge,catch=(cpu[2]~128)-128+cpu_speed,cpu[3],cpu[4]
	end
	t.tackle,t.evasion=(raw[0]+tackle)&255,(raw[1]+evasion)&255
	t.walk=(raw[2]+speed)&255;t.dribble=(raw[3]+speed)&255;t.keeper_walk=(raw[2]-5+(first and speed or speed//2))&255
	t.challenge=(raw[4]+challenge)&255;t.catch=(raw[5]+catch)&255;t.duel_level=(3+duel)&255;t.ref_exempt=first~=nil and challenge~=0
	t.first=first;t.count=second and 2 or (first and 1 or 0)
	t.stamina=stamina
end

-- 3D1C / DAAA: continuing the same field replaces both depleted
-- attributes and surpluses. DB5C grants each returning member once.
local renew<const> = function(match)
	for side=0,1 do
		local team<const> = match.teams[side]
		for index=side*11+1,side*11+10 do
			local runner<const> = match.players[index]
			runner.walk,runner.dribble,runner.stamina=team.walk,team.dribble,team.stamina
			if runner.face=='exhausted' then runner:reset_face() end
		end
		team.goalkeeper:apply_team_skills()
	end
end

local select<const> = function(id,side,difficulty)
	local record<const>: *u16 = base+22*id
	local raw<const>: *u8 = base+22*id+12
	local t<const> = {turn=0,fouls=0,outfield_count=10,id=id,formation=base+record[side],reverse=base+record[1-side],
		lanes=base+record[2],receivers=base+record[3],attack=record[4],defend=record[5],coach=raw[7],carry_role_limit=record[10]}
	tune(t,nil,nil,difficulty)
	return t
end
return {select=select,renew=renew,tune=tune,starting_stamina=starting_stamina}
