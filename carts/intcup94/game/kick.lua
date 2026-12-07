local timing<const> = require('content/action_timing')
local field_kit<const> = require('content/footballer_poses')
local cues<const> = require('audio/field_cues')
local sound<const> = require('game/sound')
local pose<const> = require('actors/footballer/pose').start
local geo<const> = require('game/geometry')
local rank<const> = require('game/relations').rank
local s16<const> = require('game/words').signed16

local ball_physics<const> = require('game/ball')
local special<const> = require('game/special_shot')
-- 8520 issues the audible contact even for an attempted aerial kick.
local launch<const> = function(match,kicker,h,speed,lift)
	sound.play(cues.kick)
	ball_physics.release(match,kicker,h,speed,lift)
end

-- cf10..cffa. The positive-X branch really tests $2400 (normally
-- beyond the line), not the mirror of $f000. Midfield keeps stick aim.
local shoot<const> = function(match,kicker,tick)
	local ball<const> = match.ball
	local h=kicker.target
	local right<const> = kicker.side==1
	if kicker.y>=0x300 and kicker.y<=0x1700 and ((right and kicker.x>=0x2400 and ((h-64)&255)>128)
		or (not right and kicker.x<=-0x1000 and ((h+64)&255)>128)) then
		local dx<const> = (right and 0x1a00 or -0x1a00)-kicker.x
		local d<const> = ((geo.polar(dx,0x1100-kicker.y)-h+128)&255)-128
		if right and d<0 then h=(h+math.max(-18,d)-(tick&1))&255
		elseif not right and d>=0 then h=(h+math.min(18,d)+(tick&1))&255
		else
			local other<const> = ((geo.polar(dx,0xb00-kicker.y)-h+128)&255)-128
			if right and other>=0 then h=(h+math.min(18,other)+(tick&1))&255
			elseif not right and other<0 then h=(h+math.max(-18,other)-(tick&1))&255 end
		end
	end
	-- a66a..a696 / 8520. The contact flag blocks re-capture by the shooter.
	kicker.target,kicker.facing=h,h
	ball.z=ball.z&65535;launch(match,kicker,h,63,0x220000);pose(kicker,field_kit.straight_kick,timing.straight_kick)
end

-- a91a..a9be and 8460. A pass has a target point, not constant gravity
-- plus a hardwired trajectory. The number of flight ticks sets its lift.
local pass_to<const> = function(match,kicker,tx,ty,speed)
	sound.play(cues.pass) -- 8460: audible even if possession changed before delivery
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
	pass_to(match,kicker,tx,ty,speed)
	if reach~=0x800 or speed~=32 then special.on_pass(match,kicker) end
end
return {launch=launch,shoot=shoot,pass=pass,pass_to=pass_to}
