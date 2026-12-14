local actor<const> = require('game/celebration_performer')
local motion<const> = require('game/celebration_motion')
local clips<const> = require('content/celebrations')
local kit<const> = require('content/footballer_poses')
local routines<const> = require('rules/celebration')
local divs<const> = require('game/words').divs
local rng<const> = require('game/random').advance
local s16<const> = require('game/words').signed16
local lineup_x<const>: *u16 = clips.lineup_x
local travel<const> = actor.travel

-- 2505c / 2501c: release the group; task 7 now moves the ball record
-- (the camera subject) towards the centre while the players run home.
local finish<const> = function(player,match,part)
	local group<const>,camera<const> = match.restart,match.tracking
	group.active=false;group.back=64;group.wide=0
	if match.score.kind~=routines.lineup then camera.angle,camera.focal=192,600 end
	match.ball.parked=true
	group.from_angle,group.from_focal=camera.angle<<16,camera.focal<<16
	group.from_x,group.from_y=player.x<<16,player.y<<16
	group.step_x,group.step_y=(-player.x)<<10,(0xe80-player.y)<<10
	group.step_angle,group.step_focal=(128-camera.angle)<<10,(344-camera.focal)<<10
	camera.lock=match.ball;camera.locked=true
	actor.return_home(player,match,part)
end

-- 24f2a: claim marks in field-slot order. Each player's delay counts
-- only after the last participant has reached the row and turned.
local row_hold<const> = function(player,match,part)
	if match.restart.barrier~=0 then return end
	part.hold=part.hold-1
	if part.hold==0 then
		actor.pose(player,part,clips.lineup,kit.lineup,player.x==0 and finish or actor.return_home)
	end
end

local row_turn<const> = function(player,match,part)
	motion.turn(player,192)
	if player.facing~=192 then player:stand(((player.facing+16)&255)>>5);return end
	match.restart.barrier=match.restart.barrier-1
	player.x,player.y=player.route.x,clips.lineup_y
	player:stand(6)
	part.hold=clips.lineup_hold
	if player.x~=0 then part.hold=part.hold+(rng(match)&7) end
	part.update=row_hold
end

local row_arrival<const> = function(player,match,part)
	player:stand(((player.facing+16)&255)>>5)
	part.update=row_turn
end

local lineup<const> = function(player,match,part)
	local group<const> = match.restart
	local x<const> = s16(lineup_x[group.row])*part.sign
	group.row=group.row+1;group.barrier=group.barrier+1
	travel(player,match,part,row_arrival,x,clips.lineup_y,28)
end

local exit_quartet<const> = function(player,match,part)
	match.restart.pair_wait=false
	travel(player,match,part,finish,0xa00*part.sign,0x1b60,28)
end

local quartet_hold<const> = function(player,match,part)
	if match.restart.barrier~=0 then return end
	local lead<const> = player==match.owner
	actor.pose(player,part,lead and clips.quartet_lead or clips.quartet,part.base,lead and exit_quartet or actor.return_home)
end

local quartet_arrival<const> = function(player,match,part)
	local group<const> = match.restart
	group.barrier=group.barrier+1
	local lead<const> = player==match.owner
	local left<const> = (lead and player.x<0) or (not lead and player.x>0x100*part.sign)
	part.base=left and kit.quartet_left or kit.quartet_right
	player.graphic=part.base
	part.update=quartet_hold
end

-- 24dde: retain the fractional arrival position and velocity. On the
-- last sample the slide hands off immediately, without an extra hold.
local sliding<const> = function(player,match,part)
	local route<const>,group<const>,clip<const> = player.route,match.restart,part.slide
	if clip.head<clips.slide_drag_turns then
		route.fx,route.fy=route.fx+route.vx,route.fy+route.vy
		route.vx,route.vy=route.vx-route.vx//32,route.vy-route.vy//32
		player.x,player.y=route.fx//65536,route.fy//65536
	else group.raised=true end
	group.x,group.y=player.x,player.y
	player.graphic=part.base+part.pose
	if clip.head==clip.last_frame then
		player.timelines:stop('celebration')
		part.slide=nil
		group.raised=false
		finish(player,match,part)
	end
end

local next_slide_pose<const> = function(player,match,part)
	player.timelines:advance('celebration')
	sliding(player,match,part)
end

local start_slide<const> = function(player,match,part)
	local left<const> = player.route.vx<0
	part.base=left and kit.slide_left or kit.slide_right
	player.facing=left and 64 or 32
	player.route.vy=clips.slide_lift
	part.slide=actor.play(player,part,clips.slide)
	part.update=next_slide_pose
	sliding(player,match,part)
end

local solo<const> = function(player,match,part)
	actor.pose(player,part,clips.solo,player.route.vx<0 and kit.solo_left or kit.solo_right,finish)
end

-- The partner is held at the mark until the lead has landed and both
-- players finish their joint pose. Neither polls the camera or the HUD.
local separate<const> = function(player,match,part)
	player.facing=192
	match.restart.partner.facing=part.land_x<0 and 160 or 96
	match.restart.paired=false
	finish(player,match,part)
end

local leap<const> = function(player,match,part)
	if part.airtime==0 then
		player.x,player.y,player.z,player.draw_z=part.land_x,part.land_y,0,0
		match.restart.paired=true
		actor.pose(player,part,clips.pair,part.base,separate)
		return
	end
	part.fx,part.fy,part.z=part.fx+part.vx,part.fy+part.vy,part.z+part.vz
	part.vz=part.vz-clips.gravity
	player.x,player.y,player.z=part.fx//65536,part.fy//65536,part.z//65536
	player.draw_z,player.graphic=player.z,part.base
	part.airtime=part.airtime-1
end

local takeoff<const> = function(player,match,part)
	local left<const> = player.x<0
	part.base=left and kit.pair_left or kit.pair_right
	part.fx,part.fy=(player.x+(left and -128 or 128))<<16,(player.y-128)<<16
	part.vx=divs((part.land_x<<16)-part.fx,clips.leap_turns)
	part.vy=divs((part.land_y<<16)-part.fy,clips.leap_turns)
	part.z,part.vz,part.airtime=0,clips.leap_speed,clips.leap_turns
	part.update=leap
	leap(player,match,part)
end

local meet_partner<const> = function(player,match,part)
	local group<const> = match.restart
	group.pair_wait=false
	if not group.pair_ready then finish(player,match,part);return end
	group.tune=0x79
	part.land_x,part.land_y=group.partner.x,group.partner.y
	travel(player,match,part,takeoff,part.land_x+(player.x<0 and 0x1e0 or -0x1e0),part.land_y+0x1a0,28,0x30a)
end

-- 247b6/248ac: gait, hand prop and airborne pose have independent clocks.
local run_up,lap_turn
local next_lap<const> = function(player,match,part)
	player.prop=nil
	part.laps=part.laps-1
	if part.jump then
		player.scene_frac,player.scene_step=0,16
		if part.laps>0 then run_up(player,match,part)
		else travel(player,match,part,meet_partner,0xa00*part.sign,0x1b60,28) end
	elseif part.laps>0 then
		actor.play(player,part,clips.wave)
		lap_turn(player,match,part)
	else meet_partner(player,match,part) end
end

local advance_lap<const> = function(player,match,part)
	if player.timelines:advance('celebration').ended then next_lap(player,match,part)
	else lap_turn(player,match,part) end
end

lap_turn=function(player,match,part)
	if part.jump then
		player.z=player.z+part.dz
		if player.z<0 then
			player.z,player.draw_z=0,0
			player.timelines:stop('celebration')
			next_lap(player,match,part)
			return
		end
		player.draw_z=player.z;part.dz=part.dz-1
		player.graphic=kit.lap+(part.dz< -1 and 16 or 8)+(((player.facing+16)&255)>>5)
	else motion.stride(player,28,kit.lap,80) end
	player.x=player.x+part.dx
	player.prop=part.prop+part.pose
	player.prop_mirror=not part.jump and part.dx<0
	part.update=advance_lap
end

local jump_stride<const> = function(player,match,part)
	if player.scene_step~=8 then run_up(player,match,part);return end
	part.dz=16
	actor.play(player,part,clips.jump)
	lap_turn(player,match,part)
end

run_up=function(player,match,part)
	player.x=player.x+part.dx
	motion.stride(player,28,kit.run,80)
	part.update=jump_stride
end

local lap_start<const> = function(player,match,part)
	part.jump=match.score.kind==routines.jumping
	part.dx=player.route.vx//65536
	if part.jump then
		part.laps=clips.jumping_laps
		part.prop=part.dx<0 and kit.jump_prop_left or kit.jump_prop_right
		run_up(player,match,part)
	else
		part.laps=clips.running_laps;part.prop=kit.wave_prop
		actor.play(player,part,clips.wave)
		lap_turn(player,match,part)
	end
end

local at_rail<const> = function(player,match,part)
	local group<const> = match.restart
	group.raised=true
	if match.score.kind==routines.quartet then
		group.x,group.y=0x100*part.sign,0x1a00
		travel(player,match,part,quartet_arrival,group.x,0x1b60,28)
	else
		group.x,group.y=0xb00*part.sign,0x1980
		travel(player,match,part,lap_start,-0xa00*part.sign,0x1b60,28)
	end
end

local approach_rail<const> = function(player,match,part)
	travel(player,match,part,at_rail,-0xb00*part.sign,0x1b60,28)
end

local sideline<const> = function(player,match,part)
	local group<const> = match.restart
	group.x,group.y=-0xc00*part.sign,0x1a80
	travel(player,match,part,approach_rail,group.x,group.y,28)
end

local begin<const> = function(player,match,part)
	local group<const>,camera<const>,kind<const> = match.restart,match.tracking,match.score.kind
	camera.lock=player;camera.locked=true;camera.offset_y=48;group.wide=1
	group.tune=0x54
	if kind==routines.lineup then
		group.tune=0x79
		lineup(player,match,part)
	elseif kind==routines.late_lead then
		group.tune=0x79
		local left<const> = ((player.facing+64)&255)>=128
		player.facing=left and 160 or 224
		actor.pose(player,part,clips.late_lead,left and kit.late_left or kit.late_right,finish)
	elseif kind==routines.slide then
		group.x,group.y=-512*part.sign,0x1400
		travel(player,match,part,start_slide,group.x,group.y,28)
	elseif kind==routines.solo then
		group.x,group.y=0,0x1600
		travel(player,match,part,solo,group.x,group.y,28)
	else
		if kind~=routines.quartet then
			group.wide=2
			-- 24b28..24b82: the chosen partner gets one turn's head start.
			if not player.captain and (match.tick+match.field_clock)&1~=0 then
				for i=player.side*11+player.slot+2,player.side*11+10 do
					local mate<const> = match.players[i]
					if not mate.captain and not mate.sent_off then
						group.partner=mate;part.update=sideline
						return
					end
				end
			end
		end
		sideline(player,match,part)
	end
end

return {begin=begin,lineup=lineup,quartet_arrival=quartet_arrival}
