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
	elseif (match.phase==match_phase.ball_out or match.phase==match_phase.foul) and match.set_piece.kind~=0 then
		-- 2f132: throw-ins pull the receiving lines inward in Y;
		-- corners use the base lanes and do not adjust X at all.
		if match.set_piece.kind==2 then y=y+(by<0xe80 and 0x300 or -0x300) end
	else
		local side<const> = match.phase==match_phase.ball_out and match.set_piece.side or match.owner.side
		local offset<const> = footballer.side==side and 0x600 or 0xb00
		x=x+(side==0 and -offset or offset)
	end
	footballer.aim_x=x+(((r&255)~128)-128)*2
	footballer.aim_y=y
end

local player<const> = require('game/player')
-- 173ac/1780a -> 13640. The positional task carries the fractional
-- registers for this run, not the normal outfielder's word-at-a-time gait.
-- 13640: D2/D3 are live Q16 registers. Arrival snaps the *record* to
-- the destination but leaves those registers alone for the caller.
local run_to<const> = function(footballer,x,y,speed)
	local dx<const>,dy<const> = x-footballer.fx//65536,y-footballer.fy//65536
	if math.abs(dx)<=speed and math.abs(dy)<=speed then footballer.x,footballer.y=x,y;return false end
	local h<const> = geo.polar(dx,dy)
	footballer.facing=geo.turn_toward(footballer.facing,h)
	local vx<const>,vy<const> = geo.vector(h,speed)
	footballer.fx,footballer.fy=footballer.fx+vx,footballer.fy+vy;footballer.x,footballer.y=footballer.fx//65536,footballer.fy//65536
	if footballer.slot==10 then footballer.gait=footballer.gait+8;footballer.motion=1
	else footballer.moving=true;footballer.stride=0xb9 end
	return true
end
local regroup<const> = function(match,footballer)
	if footballer.place==1 then
		choose(match,footballer,match.stop_x,match.stop_y,false)
		footballer.place=2;footballer.fx=(footballer.x<<16)|(footballer.x<0 and 65535 or 0);footballer.fy=(footballer.y<<16)|(footballer.y<0 and 65535 or 0)
		footballer.task=0;footballer.remaining=0;footballer.play=0;footballer.pursuing=false;footballer.boost=0
	end
	if footballer.place==2 then
		if run_to(footballer,footballer.aim_x,footballer.aim_y,footballer.walk+(footballer.walk>>1)) then return end
		footballer.gait=1;footballer.place=3
	end
	footballer.target=geo.polar(match.ball.x//65536-footballer.x,match.ball.y//65536-footballer.y)
	player.turn(footballer,footballer.target);player.ready(footballer)
end
return {choose=choose,regroup=regroup,run_to=run_to}
