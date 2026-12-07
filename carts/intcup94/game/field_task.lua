local match_phase<const> = require('rules/match_phase')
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
local resume<const> = function(match,footballer)
	local busy=false
	if footballer.held_by then return true
	elseif footballer.duel then footballer.duel(match,footballer,footballer.attacker);busy=footballer.duel~=nil
	elseif footballer.reaction then busy=reaction.advance(match,footballer)
	elseif footballer.sliding then busy=challenge.resume(match,footballer)
	elseif footballer.aerial~=0 then busy=aerial.advance(match,footballer)
	elseif footballer.pivot_left~=0 then busy=challenge.pivot_step(footballer)
	elseif footballer.turn_graphic~=0 then busy=challenge.turn_step(footballer)
	elseif footballer.action~=0 then poses.advance(footballer);busy=footballer.action~=0 end
	return busy
end

-- One original field-player task resumes exactly once in slot order.
-- The CPU and human controller share the same ongoing move and animation.
local advance<const> = function(match,footballer,t)
	local ball<const> = match.ball
	footballer.idle=0;footballer.stride=0;footballer.overlay=0;footballer.moving=false
	local busy<const> = resume(match,footballer)
	if not busy then
		if footballer.place~=0 and match.phase~=match_phase.keeper_possession and match.phase~=match_phase.ball_out and match.phase~=match_phase.foul then footballer.place=0;footballer.target=footballer.facing;footballer.task=0;footballer.remaining=0 end
		if match.phase==match_phase.foul and not match.set_piece.restart then
			footballer.target=geometry.polar(match.stop_x-footballer.x,match.stop_y-footballer.y);player.turn(footballer,footballer.target);player.ready(footballer)
		elseif (match.phase==match_phase.keeper_possession or match.phase==match_phase.ball_out or match.phase==match_phase.foul) and (footballer.place==1 or footballer.place==2 or match.phase==match_phase.keeper_possession and footballer.place==3) then regroup(match,footballer)
		elseif match.phase==match_phase.ball_out or match.phase==match_phase.foul then
			if footballer.control then footballer.target=geometry.polar(ball.x//65536-footballer.x,ball.y//65536-footballer.y)
			else
				-- 2e752: before task 08 arrives, 2924 is still the
				-- previous formation anchor, not the rolling ball.
				relations.scan(match,footballer,footballer.x,footballer.y)
				footballer.target=(geometry.polar(match.stop_x-footballer.x,match.stop_y-footballer.y)+16)&0xe0
			end
			player.turn(footballer,footballer.target);footballer.last_face=footballer.facing;player.ready(footballer)
		elseif match.phase==match_phase.field_entry then player.approach(footballer,ball)
		elseif footballer.control then
			local keys<const>,nibble<const> = ~footballer.command,footballer.command&15
			footballer.boost=0
			local before<const> = footballer.facing
			local x<const>,y<const>,moving<const> = player.move(footballer,nibble)
			footballer.moving=moving
			if footballer.has_ball then
				relations.scan(match,footballer,x,y)
				if keys&16~=0 and nibble~=15 then kick.shoot(match,footballer,t)
				elseif keys&32~=0 then
					kick.pass(match,footballer,x,y,nibble==15 and 32 or 35,nibble==15 and 0x800 or 0x1500);poses.start(footballer,0x159,5)
				elseif moving then challenge.carry(match,footballer,x,y,before)
				else relations.scan(match,footballer,x,y);footballer.x,footballer.y=x,y;ball.radius,ball.inner=0xe0,0x58 end
			else
				relations.scan(match,footballer,x,y)
				if keys&32~=0 and footballer.last_command&32~=0 and combat.try_duel(match,footballer,x,y,nibble) then return true
				elseif keys&16~=0 and footballer.last_command&16~=0
					and (ball.flags&0x8000~=0 or ball.z//65536<0x100 or (footballer.distance>=0x200 and footballer.mark_dist<0xc4000)) then
					if footballer.mark_dist>=0x14400 then challenge.slide(footballer);challenge.drift(footballer)
					else combat.close_range_strike(match,footballer,x,y);return true end
				elseif moving then challenge.shadow(footballer,x,y)
				else
					footballer.x,footballer.y=x,y
					if footballer.mark_dist<0xc4000 and footballer.mark.has_ball then
						footballer.target=geometry.polar(footballer.mark.x-x,footballer.mark.y-y)
						player.turn(footballer,footballer.target);player.ready(footballer)
					end
				end
			end
		else outfield.advance(match,footballer,t) end
	end
	return busy
end
return {advance=advance,resume=resume}
