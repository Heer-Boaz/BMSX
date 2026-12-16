local recall<const> = require('game/formation').recall
local views<const> = require('content/field_views')
local sound<const> = require('game/sound')
local cues<const> = require('audio/field_cues')
local boot<const> = require('content/field_effects').boot
local claim<const> = require('game/controls').claim
local ball_flags<const> = require('rules/ball_flags')
local stands<const> = require('game/stands')
local available<const> = require('game/relations').available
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
		if footballer~=except and available(footballer) then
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
	c.lens_target=views.play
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
	if match.field_effects:reserve(boot,taker.x,taker.y) then
		match.ball.speed,match.ball.vz=0,0
		return '/lost_boot'
	end
	return '/follow'
end

-- 19186..191ec after a missed penalty. A side with no outfielders
-- also puts the ball back in play from the keeper's hands after a goal.
local restart_in_hand<const> = function(match,side)
	local goalkeeper<const> = match.teams[side].goalkeeper
	local ball<const> = match.ball
	ball.x,ball.y,ball.z=(side==0 and 0x1800 or -0x1800)<<16,0xe00<<16,0xc0<<16
	match.set_piece=nil
	if match:has_tag('penalty_scene') then
		-- 191E2: the old field tasks wake before the keeper claims the
		-- loose ball and DC74 reloads the starting positions.
		local tick<const> = (match.field_clock+match.tick)&65535
		for i=1,22 do
			local player<const> = match.players[i]
			if not player.is_goalkeeper and not player.sent_off then player:update(match,tick) end
		end
	end
	goalkeeper:receive_restart(match)
	claim(match,goalkeeper)
	-- Normal tracking follows the holder, then the released ball.
	match.tracking.lock=nil
	match.stop_x,match.stop_y=ball.x//65536,ball.y//65536
	recall(match)
end
return {strike=strike,pick=pick,whistle=whistle,restart_in_hand=restart_in_hand}
