local restart_kind<const> = require('rules/restart_kind')
local match_phase<const> = require('rules/match_phase')
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance
local s16<const> = require('game/words').signed16
local columns<const>: *u16 = geo.lane_x

-- 2f1d2/2f2e6: open play can keep a previously issued target; 1780a
-- always issues a fresh one. Both consume a word even on an unchanged lane.
local choose<const> = function(match,footballer,bx,by,keep)
	local r<const> = rng(match)
	local col=math.min(11,math.max(0,(bx+0x1800)//1024))
	if footballer.side~=0 then col=11-col end
	local lanes<const>: *u8 = footballer.lanes
	local lane<const> = lanes[col]&127
	if keep and footballer.lane==lane then return end
	local y=((lane&0x70)<<6)+(((r>>8)~128)-128)*2+0x300+(by>=0xd00 and 0x400 or 0)
	local x=s16(columns[lane&15]);if footballer.side~=0 then x=-x end
	if keep then
		footballer.lane=lane
		if footballer.defending then x=x+(footballer.side==0 and 512 or -512) end
	elseif (match.phase==match_phase.ball_out or match.phase==match_phase.foul) and match.set_piece.kind~=restart_kind.goal_kick then
		-- 2f132: throw-ins pull the receiving lines inward in Y;
		-- corners use the base lanes and do not adjust X at all.
		if match.set_piece.kind==restart_kind.throw_in then y=y+(by<0xe80 and 0x300 or -0x300) end
	else
		local side<const> = match.phase==match_phase.ball_out and match.set_piece.side or match.owner.side
		local offset<const> = footballer.side==side and 0x600 or 0xb00
		x=x+(side==0 and -offset or offset)
	end
	footballer.aim_x=x+(((r&255)~128)-128)*2
	footballer.aim_y=y
end

local regroup<const> = function(match,footballer)
	if footballer.place==1 then
		choose(match,footballer,match.stop_x,match.stop_y,false)
		footballer.place=2;footballer.fx=(footballer.x<<16)|(footballer.x<0 and 65535 or 0);footballer.fy=(footballer.y<<16)|(footballer.y<0 and 65535 or 0)
		if footballer.attack.active_frame_work then footballer.state_machines:dispatch('abandon_attack') end
		footballer.state_machines:dispatch('leave_position')
		footballer.pursuing, footballer.boost = false, 0
	end
	if footballer.place==2 then
		if footballer:run_to_mark(footballer.aim_x,footballer.aim_y,footballer.walk+(footballer.walk>>1)) then return end
		footballer.gait=1;footballer.place=3
	end
	footballer.target=geo.polar(match.ball.x//65536-footballer.x,match.ball.y//65536-footballer.y)
	footballer:turn_toward(footballer.target);footballer:set_ready_stance()
end
return {choose=choose,regroup=regroup}
