local sound<const> = require('game/sound')
local cues<const> = require('audio/field_cues')
local camera<const> = require('video/camera')
local claim<const> = require('game/controls').claim
local ball_flags<const> = require('rules/ball_flags')
local stands<const> = require('game/stands')
local s16<const> = require('game/words').signed16

-- 177b0: nearest TWO available field players by squared distance. Prefer
-- the second within 0x500, keeping slot order on ties; not the ball ranks.
local pick<const> = function(match,side,x,y,except)
	if except and match.teams[side].outfield_count == 1 then return match.teams[side].goalkeeper end
	local start<const> = side*11+1
	local first,second=match.players[start],match.players[start]
	local d1,d2=0x7fffffff,0x7fffffff
	for i=start,start+9 do
		local footballer<const> = match.players[i]
		if footballer~=except and not footballer.sent_off and not footballer.duel.active_frame_work and footballer.action==0 and footballer.footwork.current_id~='aerial' and not footballer.assignment and footballer.place~=2 then
			local dx<const>,dy<const> = s16(x-footballer.x),s16(y-footballer.y)
			local d<const> = (dx*dx+dy*dy)~0x80000000
			if d<d1 then second,d2=first,d1;first,d1=footballer,d
			elseif d<d2 then second,d2=footballer,d end
		end
	end
	return d2<=(0x190000~0x80000000) and second or first
end

local whistle<const> = function(match)
	local c<const> = match.tracking
	match.ball.flags=match.ball.flags&(0xffff~ball_flags.stopped);c.lock=nil;c.offset_x,c.offset_y=0,0;c.locked=false
	stands.resume();match.stand_zone=-1;match.flow:transition_to('/open_play');match.score.caption=0;match.set_piece=nil
end
-- 17c2a/18108: only the original kick can lose a boot, not the retake.
local strike<const> = function(match,taker)
	local restart<const> = match.set_piece
	sound.play(cues.pass)
	match.ball.flags=match.ball.flags|ball_flags.reentering
	whistle(match)
	local phase<const> = (match.field_clock+match.tick)&31
	if restart.retake or phase>1 or (phase==1 and match.teams[taker.side].duel_level<5) then return '/follow' end
	restart.retake=true
	match:stop_for_restart('/happening',restart)
	match.state_machines:dispatch('boot_lost')
	if match.field_effects:lose_boot(taker) then
		match.ball.speed,match.ball.vz=0,0
		return '/lost_boot'
	end
	return '/follow'
end

-- 19186..191ec after a missed penalty. A side with no outfielders
-- also puts the ball back in play from the keeper's hands after a goal.
local restart_in_hand<const> = function(match,side)
	local goalkeeper<const> = match.teams[side].goalkeeper
	goalkeeper:receive_restart(match)
	claim(match,goalkeeper)
	match.tracking.lock=goalkeeper;camera.cut(match,goalkeeper.x//16,160)
	match.stop_x,match.stop_y=goalkeeper.x,goalkeeper.y;match.flow:transition_to('/keeper_possession');match.set_piece=nil
	for i=1,22 do
		local footballer<const> = match.players[i]
		if not footballer.is_goalkeeper and not footballer.sent_off then footballer.place=1 end
	end
end
return {strike=strike,pick=pick,whistle=whistle,restart_in_hand=restart_in_hand}
