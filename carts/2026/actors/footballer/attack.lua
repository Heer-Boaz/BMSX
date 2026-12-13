local timing<const> = require('content/action_timing')
local keeper_tags<const> = require('actors/goalkeeper/states').tags
local finishing<const> = require('content/finishing')
local field_kit<const> = require('content/footballer_poses')
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local kick<const> = require('game/kick')
local poses<const> = require('actors/footballer/pose')
local aerial<const> = require('actors/footballer/aerial')
local challenge<const> = require('actors/footballer/challenges')
local scan<const> = require('game/relations').scan
local running_feint<const> = require('content/aerial_poses').running_feint

-- 2e8ec: one cursor per team, not one random receiver per tick.
local choose<const> = function(match,striker)
	local choices<const>: *u8 = striker.receivers
	local cursor=match.pass_cursor[striker.side]
	if (match.history&3)==1 or (match.history&3)==2 then cursor=cursor+1 end
	striker.receiver=nil
	for i=0,3 do
		cursor=cursor&7
		local slot<const> = choices[cursor]
		local candidate<const> = match.players[striker.side*11+slot+1]
		if candidate~=striker and not candidate.reaction and not candidate.sent_off then striker.receiver=candidate;break end
		cursor=cursor+1
	end
	match.pass_cursor[striker.side]=cursor&7
	striker.held_ticks=0;striker.new_turn=false
end

-- 2eb9c is five stationary turns; a7a0 is a moving-input pivot with
-- the simulated joystick released. Neither kicks the ball at issue time.
local pass_wait<const>,straight<const>,heel<const>,fast<const> = 1,2,3,4
local resume<const> = function(match,striker)
	local ball<const> = match.ball
	if striker.play==fast then
		if striker.play_wait==0 then
			striker.feint_cell=striker.feint_cell+1
			if striker.feint_cell>#running_feint then striker.play=0;striker.kick_graphic=0;return false end
			striker.play_wait=running_feint[striker.feint_cell].ticks
		end
		local dx<const>,dy<const> = geo.vector(striker.target,striker.dribble)
		striker.x,striker.y=striker.x+dx//65536,striker.y+dy//65536
		striker.kick_graphic=running_feint[striker.feint_cell].pose+(((striker.facing+16)&255)>>5)
		striker.play_wait=striker.play_wait-1
		return true
	end
	if striker.play==pass_wait then
		if striker.play_wait>0 then
			scan(match,striker,striker.x,striker.y);striker:turn_toward(striker.target);striker.last_face=striker.facing
			striker.play_wait=striker.play_wait-1;return true
		end
		if match.owner==striker then kick.pass(match,striker,striker.x,striker.y,32+match.round,striker.pass_reach) end
		poses.start(striker,field_kit.pass,timing.pass)
	elseif striker.play==heel then
		local face<const> = striker.facing
		if match.owner==striker then kick.pass(match,striker,striker.x,striker.y,32+match.round,striker.pass_reach) end
		sound.play(0x30);sound.play(0x07) -- a6f6/a700: SUPER TECH, FINE PLAY
		striker.facing=face;poses.start(striker,striker.heel_base+3,timing.backheel_follow,1)
	else
		if match.owner==striker then ball.z=ball.z&65535;kick.launch(match,striker,striker.target,63,0x220000) end
		poses.start(striker,field_kit.straight_kick,timing.straight_kick)
	end
	striker.play=0
	return true
end

local shot<const> = function(match,striker,t,h,first_touch_bonus)
	local prev<const> = striker.target
	local turn<const> = (prev-h)&65535
	striker.facing=prev;striker.target=h
	if striker.held_ticks==0 and (t&7)<=first_touch_bonus+match.skill+match.round then
		aerial.begin(match,striker,t,prev,((match.history&3)==0 or (match.history&3)==3) and (match.ball.z>>16)>=24)
	elseif ((turn&0xff00)|((turn+32)&255))>64 then
		-- 2fbd4..2fbde: SUB.W, ADDI.B, then CMP.W (the pass uses CMP.B).
		striker.command=63;striker.play=straight;challenge.pivot(striker,prev,false)
	elseif striker.held_ticks<16 then
		striker.facing=h;striker.play=straight;resume(match,striker)
	else
		-- a606 / cdd8, unlike a66a: continue moving throughout the
		-- kick and follow-through. The ROM supplies duration/graphic pairs.
		striker.facing=h;match.ball.z=match.ball.z&65535;kick.launch(match,striker,h,63,0x220000)
		striker.play=fast;striker.play_wait=0;striker.feint_cell=0;resume(match,striker)
	end
end

local pass<const> = function(match,striker,t,h,reach)
	local prev<const> = striker.target
	if reach>=0x1500 then reach=0x1500 end
	striker.facing=prev;striker.target=h;striker.pass_reach=reach
	if reach>=0x1000 and (t&15)+1<match.round+match.skill+(math.abs(match.ball.x//65536)>0x1000 and 3 or 0) then
		if striker.held_ticks==0 then aerial.begin(match,striker,t,prev,match.ball.speed>=16 and (match.ball.z>>16)>=16)
		elseif ((prev-h+32)&255)>64 then
			striker.command=63;striker.play=straight;challenge.pivot(striker,prev,false)
		else striker.facing=h;striker.play=straight;resume(match,striker) end
	elseif reach<=0x800 and (h&127)==0 and ((prev-h+0x90)&255)<=0x20 then
		-- a6a8 locks the ball to the boot before the backheel.
		sound.play(0x3a) -- a6b2
		local ball<const> = match.ball
		ball.flags=ball.flags|0x800;ball.x=(striker.x<<16)|(ball.x&65535);ball.y=(striker.y<<16)|(ball.y&65535);ball.vx,ball.vy=0,0
		striker.heel_base=field_kit.backheel+(((h+64)&128)~=0 and 0 or 4)
		striker.play=heel;poses.start(striker,striker.heel_base,timing.backheel_windup,1)
	elseif ((prev-h+32)&255)>64 then
		striker.command=63;striker.play=pass_wait;striker.play_wait=0;challenge.pivot(striker,prev,false)
	else
		striker.play=pass_wait;striker.play_wait=5;resume(match,striker)
	end
end

-- 2f80c..2fbf8, first-round USA/FRA. The carrier first checks pressure
-- in midfield, then the keeper's actual lane and distance in the box.
local decide<const> = function(match,striker,t)
	if striker.new_turn then choose(match,striker) end
	local r<const> = striker.receiver
	local x<const> = striker.side==0 and -striker.x or striker.x
	if x+(match.rng&255)<0x1200 then
		if striker.held_ticks==0 or not r or r.role==striker.last_receiver then return false end
		local opp<const> = match.ranks[1-striker.side][1]
		local threshold=math.min(0x430,0x70+8*((t&7)+match.difficulty+4*(2*match.round+match.skill)))
		if ((opp.bearing-striker.target+64)&255)>128 then threshold=math.min(0x280,threshold) end
		if opp.reaction or opp.distance>threshold then
			if striker.role<=3 then return false end
			local dx<const>,dy<const> = striker.aim_x-match.ball.x//65536,striker.aim_y-match.ball.y//65536
			if dx*dx+dy*dy<=0x640000 and r.distance>0xa00+8*(match.difficulty+match.round+match.skill) then return false end
		end
	else
		local keeper<const> = match.teams[1-striker.side].goalkeeper
		local aim_low<const> = keeper.y<finishing.keeper_top or
			(keeper.y<finishing.keeper_bottom and striker.y>=finishing.centre_line)
		local aim_y<const> = (aim_low and finishing.lower_target or finishing.upper_target)+(match.rng&511)-256
		local dx<const> = (striker.side==0 and -finishing.goal_depth or finishing.goal_depth)-striker.x
		local dy<const> = aim_y-striker.y
		local heading<const> = geo.polar(dx,dy)

		-- A keeper already diving cannot close the shooting lane. On the
		-- rebound, the angle of the shot sets the first-touch window.
		if keeper:has_tag(keeper_tags.save_committed) then
			local bonus<const> = (dx<0 and finishing.westward or 0)+(dy<0 and finishing.northward or 0)
				+(math.abs(dy)>math.abs(dx) and finishing.steep or 0)
			shot(match,striker,t,heading,bonus)
			return true
		end

		local bearing<const>,distance<const> = geo.polar(keeper.x-striker.x,keeper.y-striker.y)
		local middle<const> = striker.y>finishing.central_top and striker.y<finishing.central_bottom
		local open_lane<const> = ((bearing-heading+finishing.cover_angle)&255)>2*finishing.cover_angle
		if open_lane or distance<finishing.close_range or
			(middle and ((x>=finishing.first_time_depth and striker.held_ticks==0) or (t&127)>=finishing.shoot_from)) then
			shot(match,striker,t,heading,distance)
			return true
		end
		if (not middle or (t&127)<32) and x<0x1300+(t&0x2ff) then return false end
		if not r or (match.rng&3)~=0 or r.role==striker.last_receiver then
			striker.last_receiver=-1
			local dest<const> = (match.rng&0x2ff)+0xf80
			local down<const> = striker.y<=0xe80
			pass(match,striker,t,down and 64 or 192,math.max(0x800,(2*(down and dest-striker.y or striker.y-dest))&65535))
			return true
		end
	end
	striker.last_receiver=r.role
	pass(match,striker,t,(r.bearing+0x90)&0xe0,math.max(0x600,math.min(0x1400,r.distance*2)))
	return true
end
return {decide=decide,resume=resume}
