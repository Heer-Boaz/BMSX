local regroup<const> = require('game/formation').regroup
local player<const> = require('game/player')
local geometry<const> = require('game/geometry')
local kick<const> = require('game/kick')
local poses<const> = require('game/poses')
local relations<const> = require('game/relations')
local outfield<const> = require('game/outfield')
local aerial<const> = require('game/aerial')
local challenge<const> = require('game/challenge')
local combat<const> = require('game/field_combat')
local reaction<const> = require('game/reaction')
-- Yielding actions already in flight still own the actor at a stoppage.
local resume<const> = function(m,a)
	local busy=false
	if a.held_by then return true
	elseif a.duel then a.duel(m,a,a.attacker);busy=a.duel~=nil
	elseif a.reaction then busy=reaction.advance(m,a)
	elseif a.sliding then busy=challenge.resume(m,a)
	elseif a.aerial~=0 then busy=aerial.advance(m,a)
	elseif a.pivot_left~=0 then busy=challenge.pivot_step(a)
	elseif a.turn_graphic~=0 then busy=challenge.turn_step(a)
	elseif a.action~=0 then poses.advance(a);busy=a.action~=0 end
	return busy
end

-- One original field-player task resumes exactly once in slot order.
-- The CPU and human controller share the same ongoing move and animation.
local advance<const> = function(m,a,t)
	local b<const> = m.ball
	a.idle=0;a.stride=0;a.overlay=0;a.moving=false
	local busy<const> = resume(m,a)
	if not busy then
		if a.place~=0 and m.phase~=4 and m.phase~=3 and m.phase~=6 then a.place=0;a.target=a.facing;a.task=0;a.remaining=0 end
		if m.phase==6 and not m.set_piece.restart then
			a.target=geometry.polar(m.stop_x-a.x,m.stop_y-a.y);player.turn(a,a.target);player.ready(a)
		elseif (m.phase==4 or m.phase==3 or m.phase==6) and (a.place==1 or a.place==2 or m.phase==4 and a.place==3) then regroup(m,a)
		elseif m.phase==3 or m.phase==6 then
			if a.control then a.target=geometry.polar(b.x//65536-a.x,b.y//65536-a.y)
			else
				-- 2e752: before task 08 arrives, 2924 is still the
				-- previous formation anchor, not the rolling ball.
				relations.scan(m,a,a.x,a.y)
				a.target=(geometry.polar(m.stop_x-a.x,m.stop_y-a.y)+16)&0xe0
			end
			player.turn(a,a.target);a.last_face=a.facing;player.ready(a)
		elseif m.phase==0 then player.approach(a,b)
		elseif a.control then
			local keys<const>,nibble<const> = ~a.command,a.command&15
			a.boost=0
			local before<const> = a.facing
			local x<const>,y<const>,moving<const> = player.move(a,nibble)
			a.moving=moving
			if a.has_ball then
				relations.scan(m,a,x,y)
				if keys&16~=0 and nibble~=15 then kick.shoot(m,a,t)
				elseif keys&32~=0 then
					kick.pass(m,a,x,y,nibble==15 and 32 or 35,nibble==15 and 0x800 or 0x1500);poses.start(a,0x159,5)
				elseif moving then challenge.carry(m,a,x,y,before)
				else relations.scan(m,a,x,y);a.x,a.y=x,y;b.radius,b.inner=0xe0,0x58 end
			else
				relations.scan(m,a,x,y)
				if keys&32~=0 and a.last_command&32~=0 and combat.b(m,a,x,y,nibble) then return true
				elseif keys&16~=0 and a.last_command&16~=0
					and (b.flags&0x8000~=0 or b.z//65536<0x100 or (a.distance>=0x200 and a.mark_dist<0xc4000)) then
					if a.mark_dist>=0x14400 then challenge.slide(a);challenge.drift(a)
					else combat.close_a(m,a,x,y);return true end
				elseif moving then challenge.shadow(a,x,y)
				else
					a.x,a.y=x,y
					if a.mark_dist<0xc4000 and a.mark.has_ball then
						a.target=geometry.polar(a.mark.x-x,a.mark.y-y)
						player.turn(a,a.target);player.ready(a)
					end
				end
			end
		else outfield.advance(m,a,t) end
	end
	return busy
end
return {advance=advance,resume=resume}
