local restart_kind<const> = require('rules/restart_kind')
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance
local s16<const> = require('game/words').signed16
local columns<const>: *u16 = geo.lane_x

-- 2f1d2/2f2e6: open play can keep a previously issued target; 1780a
-- always issues a fresh one. Both consume a word even on an unchanged lane.
local choose<const> = function(match,footballer,bx,by,keep)
	local r<const> = rng(match)
	local col=math.min(11,math.max(0,(bx+0x1800) >>> 10))
	if footballer.side~=0 then col=11-col end
	local lanes<const>: *u8 = footballer.lanes
	local lane<const> = lanes[col]&127
	if keep and footballer.lane==lane then return end
	local y=((lane&0x70)<<6)+(((r>>8)~128)-128)*2+0x300+(by>=0xd00 and 0x400 or 0)
	local x=s16(columns[(lane&15)+(keep and match.teams[footballer.side].overrun and 12 or 0)]);if footballer.side~=0 then x=-x end
	x=x+(((r&255)~128)-128)*2
	if keep then
		footballer.lane=lane
		if footballer.defending then x=x+(footballer.side==0 and 512 or -512) end
	elseif match.set_piece and match.set_piece.kind~=restart_kind.goal_kick then
		-- 2f142: keep a clear radius around the foul, both during
		-- the booking and when the free kick is actually prepared.
		if match.set_piece.kind==restart_kind.foul then
			local heading<const>,distance<const> = geo.polar(x-bx,y-by)
			if distance<=0x400 then
				local dx<const>,dy<const> = geo.vector(heading,0x400)
				x,y=bx+(dx >>> 16),by+(dy >>> 16)
			end
		elseif match.set_piece.kind==restart_kind.throw_in then
			y=y+(by<0xe80 and 0x300 or -0x300)
		end
	elseif match.set_piece or match:has_tag('keeper_service') then
		-- 2F106: a pending run first issued in goal mode has no keeper offset.
		local side<const> = match.set_piece and match.set_piece.side or match.owner.side
		local offset<const> = footballer.side==side and 0x600 or 0xb00
		x=x+(side==0 and -offset or offset)
	end
	footballer.aim_x=x
	footballer.aim_y=y
end

-- 9D9E → 9E9E: a released player has no run left to perform.
-- BC4A tracks the ball, not the last formation anchor at 2924.
local settle<const> = function(footballer)
	footballer.place=3
	footballer.gait,footballer.side_gait=0,0
end

-- 17554 / 17500: a new formation order does not replace an assigned
-- task, including a run towards a mark from an earlier order.
local recall<const> = function(match,side)
	for team=side or 0,side or 1 do
		local first<const> = team*11+1
		for i=first,first+9 do
			local player<const> = match.players[i]
			if not player.sent_off and not player.assignment and player.place~=2 then player.place=1 end
		end
	end
end

local regroup<const> = function(match,footballer)
	if footballer.place==1 then
		choose(match,footballer,match.stop_x,match.stop_y,false)
		footballer.place=2;footballer.fx=(footballer.x<<16)|(footballer.x<0 and 65535 or 0);footballer.fy=(footballer.y<<16)|(footballer.y<0 and 65535 or 0)
		footballer.state_machines:dispatch('interrupted')
		footballer.pursuing, footballer.boost = false, 0
	end
	if footballer.place==2 then
		if footballer:run_to_mark(footballer.aim_x,footballer.aim_y,footballer.walk+(footballer.walk>>1)) then return end
		settle(footballer)
	end
	footballer.target=geo.polar((match.ball.x >>> 16)-footballer.x,(match.ball.y >>> 16)-footballer.y)
	footballer:turn_toward(footballer.target);footballer:set_ready_stance()
end
-- 3AF4 / DC74: the opening formation stays until side zero scores.
-- After each goal the conceding side takes the next kickoff.
local home<const> = function(match,footballer)
	local team<const> = match.teams[footballer.side]
	local rows<const>: *u16 = match.score.side==0 and team.reverse or team.formation
	local idx<const> = footballer.slot*3
	local x<const>,y<const> = rows[idx+1],rows[idx+2]
	return footballer.side==0 and x or -x,y
end
return {home=home,choose=choose,recall=recall,regroup=regroup,settle=settle}
