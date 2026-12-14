local actor<const> = require('game/celebration_performer')
local motion<const> = require('game/celebration_motion')
local clips<const> = require('content/celebrations')
local kit<const> = require('content/footballer_poses')
local routines<const> = require('rules/celebration')
local divs<const> = require('game/words').divs

-- 24b28..24b82: only a later field slot can get the head start.
local choose_partner<const> = function(match)
	local scorer<const> = match.owner
	if scorer.captain or (match.tick+match.field_clock)&1==0 then return end
	for i=scorer.side*11+scorer.slot+2,scorer.side*11+10 do
		local mate<const> = match.players[i]
		if not mate.captain and not mate.sent_off then return mate end
	end
end

local wait_for_scorer<const> = function(player,match,part)
	if not match.restart.active then actor.return_home(player,match,part) end
end

local at_mark<const> = function(player,match,part)
	local group<const> = match.restart
	if not group.partner then actor.return_home(player,match,part);return end
	group.partner_ready=true
	group.x,group.y=player.x,player.y
	player.graphic=player.x<0 and kit.pair_left+1 or kit.pair_right+1
	part.update=wait_for_scorer
end

local partner<const> = function(player,match,part)
	actor.travel(player,match,part,at_mark,clips.partner_x*part.sign,clips.partner_y,32)
end

local separate<const> = function(player,match,part)
	player.facing=192
	match.restart.partner.facing=part.land_x<0 and 160 or 96
	actor.finish(player,match,part)
end

local land<const> = function(player,match,part)
	player.x,player.y,player.z,player.draw_z=part.land_x,part.land_y,0,0
	actor.pose(player,part,clips.pair,part.base,separate)
end

local takeoff<const> = function(player,match,part)
	local left<const> = player.x<0
	part.base=left and kit.pair_left or kit.pair_right
	part.launch_x,part.launch_y=(player.x+(left and -128 or 128))<<16,(player.y-128)<<16
	part.vx=divs((part.land_x<<16)-part.launch_x,clips.leap_turns)
	part.vy=divs((part.land_y<<16)-part.launch_y,clips.leap_turns)
	actor.play(player,part,clips.leap,land)
end

local meet_partner<const> = function(player,match,part)
	local group<const> = match.restart
	if not group.partner_ready then
		group.partner=nil
		actor.finish(player,match,part)
		return
	end
	group.partner_ready=false
	group.encore=true
	part.land_x,part.land_y=group.partner.x,group.partner.y
	actor.travel(player,match,part,takeoff,part.land_x+(player.x<0 and 0x1e0 or -0x1e0),part.land_y+0x1a0,28,0x30a)
end

-- Take off on the next stride through the launch pose. The gait retains
-- its fractional distance between field turns; the jump itself is a clip.
local run_up
local landed<const> = function(player,match,part)
	player.prop=nil
	player.scene_frac,player.scene_step=0,16
	part.laps=part.laps-1
	if part.laps>0 then run_up(player,match,part)
	else actor.travel(player,match,part,meet_partner,0xa00*part.sign,0x1b60,28) end
end

local jump_stride<const> = function(player,match,part)
	if player.scene_step==8 then actor.play(player,part,clips.jump,landed)
	else run_up(player,match,part) end
end

run_up=function(player,match,part)
	player.x=player.x+part.dx
	motion.stride(player,28,kit.run,80)
	part.update=jump_stride
end

local function waved(player,match,part)
	part.laps=part.laps-1
	if part.laps>0 then actor.play(player,part,clips.wave,waved)
	else
		player.prop=nil
		meet_partner(player,match,part)
	end
end

local start<const> = function(player,match,part)
	part.dx=player.route.vx//65536
	if match.score.kind==routines.jumping then
		part.laps=clips.jumping_laps
		part.prop=part.dx<0 and kit.jump_prop_left or kit.jump_prop_right
		player.prop_mirror=false
		run_up(player,match,part)
	else
		part.laps=clips.running_laps
		part.prop=kit.wave_prop
		player.prop_mirror=part.dx<0
		actor.play(player,part,clips.wave,waved)
	end
end

return {choose_partner=choose_partner,partner=partner,start=start}
