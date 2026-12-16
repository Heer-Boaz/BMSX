local geo<const> = require('game/geometry')
local divs<const> = require('game/words').divs
local random<const> = require('game/random').advance
local available<const> = require('game/relations').available
local contact<const> = require('rules/contact')
local hit<const> = require('actors/footballer/hit_reactions').hit

-- 1825A / 18294 / 18464: aim and collide on the kicking side.
-- Task 40 picks the closest eligible teammate after all field turns (last on ties).
-- The boot aims beyond him. Distance controls drag independently of velocity.
local launch<const> = function(match,boot)
	local taker<const> = match.owner
	local heading<const> = match.ball.heading
	local target,distance=taker,0xffff
	boot.first_player=(match.ball.flags&1)*11+1
	for slot=boot.first_player,boot.first_player+9 do
		local player<const> = match.players[slot]
		if available(player) and player.place~=2 then
			local angle<const>,range<const> = geo.polar(player.x-boot.x,player.y-boot.y)
			if ((angle-heading+32)&255)<=64 and range<=distance then
				target,distance=player,range
			end
		end
	end
	local angle<const>,range<const> = geo.polar(target.x-boot.x,target.y-boot.y)
	local dx<const>,dy<const> = geo.vector(angle,range+192)
	boot.fx,boot.fy,boot.fz=boot.x<<16,boot.y<<16,taker.z<<16
	boot.vx,boot.vy,boot.vz=divs(dx,60),divs(dy,60),0x30c000
	boot.blink=boot.effect.blink
	boot.speed,boot.kit=distance//60,taker.kit
	boot.base=boot.effect.first+8*(random(match)%3)
	boot.frame,boot.age,boot.hit=match.tick+match.field_clock,0,false
	match.tracking.lock,match.tracking.locked=boot,true
	match:emit('boot_launch')
end

local settle<const> = function(match,subject)
	match:emit('happening')
	match.tracking.lock=subject
	match.state_machines:dispatch('boot_settled')
end

-- 18460: a boot can bounce off several players. Only the first impact
-- redirects the camera and wakes the restart controller.
local collide<const> = function(match,boot)
	for slot=boot.first_player,boot.first_player+9 do
		local player<const> = match.players[slot]
		if not player.sent_off and player.hit_flags~=contact.flying_boot and
			((boot.x-player.x+40)&65535)<80 and ((boot.y-player.y+32)&65535)<64 and
			((boot.z-player.z)&65535)<448 then
			match:emit('boot_hit')
			hit(player,nil,contact.flying_boot|contact.keep_facing)
			boot.vx=boot.vx//2
			-- 184da is ASR.L D1,D1, not the immediate shift used for X.
			local shift<const> = boot.vy&63
			boot.vy=shift>=31 and (boot.vy<0 and -1 or 0) or boot.vy//(1<<shift)
			boot.vz=math.abs(boot.vz)//2
			if not boot.hit then
				boot.hit=true
				settle(match,player)
			end
		end
	end
end

local advance<const> = function(match,boot)
	boot.age=boot.age+1
	if boot.age>=30 and boot.speed<=8 then
		if (match.field_clock+match.tick)&1==0 then
			boot.blink=boot.blink-1
			if boot.blink<0 then
				boot.effect=nil
				if not boot.hit then settle(match,nil) end
			end
			return false
		end
		boot.frame=boot.blink
	else
		boot.fx,boot.fy=boot.fx+boot.vx,boot.fy+boot.vy
		boot.vz=math.max(-0x800000,boot.vz-0x1a000)
		boot.fz=boot.fz+boot.vz
		if boot.fz<0 then
			boot.fz,boot.vz=0,(-boot.vz)>>1
			if boot.vz<0x68000 then boot.vz=0 end
			boot.speed=boot.speed-(boot.speed>>2)
			boot.vx,boot.vy=boot.vx-boot.vx//4,boot.vy-boot.vy//4
		end
		boot.x,boot.y,boot.z=boot.fx//65536,boot.fy//65536,boot.fz//65536
		if boot.age>=30 then collide(match,boot) end
		boot.frame=boot.frame+1
	end
	boot.graphic=boot.base+((boot.frame>>2)&7)
	return true
end

return {launch=launch,advance=advance}
