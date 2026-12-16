local stands<const> = require('game/stands')
local weight<const> = require('rules/highlights')
local pitch<const> = require('rules/pitch')
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local rank<const> = require('game/relations').rank
local s16<const> = require('game/words').signed16

local special<const> = require('game/special_shot')
-- 8520 issues the audible contact even for an attempted aerial kick.
local launch<const> = function(match,kicker,h,speed,lift)
	sound.play(cues.kick)
	match.ball:release(match.owner,kicker,h,speed,lift)
end

-- cf10..cffa. The positive-X branch really tests $2400 (normally
-- beyond the line), not the mirror of $f000. Midfield keeps stick aim.
local aim<const> = function(kicker,tick)
	local h=kicker.target
	if not kicker.control then return h end -- CF10: CPU shots retain their chosen heading.
	local right<const> = kicker.side==1
	if kicker.y>=0x300 and kicker.y<=0x1700 and ((right and kicker.x>=0x2400 and ((h-64)&255)>128)
		or (not right and kicker.x<=-0x1000 and ((h+64)&255)>128)) then
		local dx<const> = (right and pitch.goal_line or -pitch.goal_line)-kicker.x
		local d<const> = ((geo.polar(dx,0x1100-kicker.y)-h+128)&255)-128
		if right and d<0 then h=(h+math.max(-18,d)-(tick&1))&255
		elseif not right and d>=0 then h=(h+math.min(18,d)+(tick&1))&255
		else
			local other<const> = ((geo.polar(dx,0xb00-kicker.y)-h+128)&255)-128
			if right and other>=0 then h=(h+math.min(18,other)+(tick&1))&255
			elseif not right and other<0 then h=(h+math.max(-18,other)-(tick&1))&255 end
		end
	end
	return h
end

-- A606 / A66A: same launch, different follow-through. A lost
-- possession during a pivot leaves the kick animation but not a shot.
local shoot<const> = function(match,kicker,heading,running)
	kicker.target,kicker.facing=heading,heading
	if running and stands.boot_lock then kicker:emit('crowd_boot_lock') end
	if match.owner==kicker then
		match.highlight=weight.shot
		match.ball.z=match.ball.z&65535
		launch(match,kicker,heading,63,0x220000)
	end
	kicker.state_machines:dispatch(running and 'running_follow' or 'shot_follow')
end

-- a91a..a9be and 8460. A pass has a target point, not constant gravity
-- plus a hardwired trajectory. The number of flight ticks sets its lift.
local pass_to<const> = function(match,kicker,tx,ty,speed)
	if kicker~=match.owner then return end -- 846a, before touching any flight word
	local ball<const> = match.ball
	local angle<const>,distance<const> = geo.polar(tx-ball.x//65536,ty-ball.y//65536)
	ball.flags=(ball.flags & 0x77ff)|0x3000
	ball.land_x,ball.land_y,ball.land_ticks=tx,ty,distance//speed
	rank(match,match.landing,tx,ty,false)
	ball.released_by=kicker.control;ball.kicks=ball.kicks+1;ball.heading,ball.speed,ball.vz=angle,speed,(ball.land_ticks*0xd0)<<8
	kicker.has_ball=false
end
local pass<const> = function(match,kicker,x,y,speed,reach)
	local ball<const> = match.ball
	local dx<const>,dy<const> = geo.vector(kicker.target,reach)
	local tx<const>,ty<const> = s16(x+dx//0x20000),s16(y+dy//0x20000)
	local ex<const>,ey<const> = s16(ball.x//65536-x),s16(ball.y//65536-y)
	if ex*ex+ey*ey>=0x1000 then
		local fx<const>,fy<const> = geo.vector(kicker.target,0x80)
		ball.x=((x+fx//0x20000)<<16)|(ball.x&65535)
		ball.y=((y+fy//0x20000)<<16)|(ball.y&65535)
	end
	kicker.facing=kicker.target
	ball.z=ball.z&65535 -- a9b4 belongs to the field pass, not to the shared release
	match.highlight=weight.pass
	sound.play(cues.pass)
	pass_to(match,kicker,tx,ty,speed)
	if reach~=0x800 or speed~=32 then special.on_pass(match,kicker) end
end
-- A91E samples the stick at contact, including the third frame of
-- a chip (A8A8). D3F8 instead forces a directed pass for a paid order.
local field_pass<const> = function(match,kicker,x,y,chip)
	if kicker.control and kicker.command&15==15 then
		pass(match,kicker,x,y,32,0x800)
	elseif chip then
		pass(match,kicker,x,y,20,0xa00)
	elseif kicker.control then
		pass(match,kicker,x,y,35,0x1500)
	else
		pass(match,kicker,x,y,kicker.pass_speed,kicker.pass_reach)
	end
end

-- A6D8: plant the ball on the proposed step, without moving the player.
local backheel<const> = function(match, kicker, x, y)
	local ball<const> = match.ball
	ball.x, ball.y = (x << 16) | (ball.x & 65535), (y << 16) | (ball.y & 65535)
	ball.vx, ball.vy = 0, 0
	kicker.state_machines:dispatch('backheel')
end

return {backheel=backheel,aim=aim,launch=launch,shoot=shoot,pass=pass,field_pass=field_pass,pass_to=pass_to}
