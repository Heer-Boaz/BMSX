local motion<const> = require('game/celebration_motion')
local clips<const> = require('content/celebrations')
local routines<const> = require('rules/celebration')
local kit<const> = require('content/footballer_poses')
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance

-- Movement and manual pose channels consume the same player's field turn.
-- An arrival or clip end hands that turn directly to the next action.
local moving<const> = function(player,match,part)
	if not motion.advance(player,match) then part.arrive(player,match,part) end
end

local travel<const> = function(player,match,part,arrive,x,y,speed,curve,quick,clamp)
	motion.travel(player,x,y,speed,curve,quick,clamp)
	part.arrive,part.update=arrive,moving
	motion.advance(player,match)
end

local chase<const> = function(player,match,part,arrive,heading,control,speed,orbit)
	motion.chase(player,heading,control,speed,orbit)
	part.arrive,part.update=arrive,moving
	motion.advance(player,match)
end

-- The completion runs in the player's slot. A transition may start a
-- second clip here; only its first sample belongs to this turn.
local clip_finished<const> = function(player,next_action)
	next_action(player,player.scene.members.match,player.celebration)
end

local advance_clip<const> = function(player)
	player.timelines:advance('celebration')
end

local play<const> = function(player,part,clip,after)
	if part.clip~=clip then
		player.timelines:register('celebration',clip)
		part.clip=clip
	end
	part.update=advance_clip
	player.timelines:play('celebration',nil,clip_finished,after)
end

local pose<const> = function(player,part,clip,base,after)
	player.layer2,player.layer3=0,0
	part.base=base
	play(player,part,clip,after)
end

-- 9d9e: re-enter the player's field task, not a new exhibition record.
local complete<const> = function(player,match,part)
	player.z=0;player.draw_z=0;player.task=0;player.play=0;player.remaining=0;player.place=0;player.pursuing=false;player.gait=0;player.side_gait=0
	player.boost=0;player.new_turn=true;player.target=player.facing;player.last_face=player.facing;player.held_ticks=0;player.has_ball=false
	player.stride=0;player.idle=0;player.moving=false;player.overlay=0;player.kick_graphic=0;player.approach=false
	part.update=nil
	match.restart.pending=match.restart.pending-1
end

local face_ball<const> = function(player,match,part)
	if player.facing==part.heading then complete(player,match,part);return end
	motion.turn(player,part.heading)
	player:stand(((player.facing+16)&255)>>5)
end

local at_home<const> = function(player,match,part)
	player.x,player.y=player.route.x,player.route.y
	part.heading=(geo.polar(match.ball.x//65536-player.x,match.ball.y//65536-player.y)+16)&0xe0
	-- Even a player already facing the ball submits one ready stance.
	motion.turn(player,part.heading)
	player:stand(((player.facing+16)&255)>>5)
	part.update=face_ball
end

local return_home<const> = function(player,match,part)
	local x<const>,y<const> = motion.home(match,player)
	player.scene_step,player.scene_frac=0,0
	local lineup<const> = match.score.kind==routines.lineup
	travel(player,match,part,at_home,x,y,28,not lineup and 0x308,true,not lineup and player~=match.owner)
end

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
	return_home(player,match,part)
end

-- 173d4..174d0: the conceding side steers towards its formation with
-- signed subpixel origins and turns towards the centre, not the live ball.
local retreat<const> = function(player,match,part)
	local speed<const> = player.walk*2
	local dx<const>,dy<const> = part.home_x-player.x,part.home_y-player.y
	if math.abs(dx)>speed or math.abs(dy)>speed then
		local heading<const> = geo.polar(dx,dy)
		player.facing=geo.turn_toward(player.facing,heading)
		local vx<const>,vy<const> = geo.vector(heading,speed)
		part.fx,part.fy=part.fx+vx,part.fy+vy
		player.x,player.y=part.fx//65536,part.fy//65536
		motion.stride(player,speed,kit.run,80)
		return
	end
	player.x,player.y=part.home_x,part.home_y
	local heading<const> = (geo.polar(player.x,player.y-0xe80)+128)&255
	if ((heading-player.facing+8)&255)>16 then
		player.facing=(player.facing+(((heading-player.facing)&255)<128 and 8 or -8))&255
		player:stand(((player.facing+16)&255)>>5)
		return
	end
	player.facing=heading
	complete(player,match,part)
end

local leave_pitch_pose<const> = function(player,match,part)
	if match.owner==player then
		match.tracking.lock=nil;match.tracking.locked=false;match.tracking.offset_y=0
	end
	player.layer2,player.layer3=0,0
	part.home_x,part.home_y=motion.home(match,player)
	part.fx,part.fy=(player.x<<16)|(player.x<0 and 65535 or 0),(player.y<<16)|(player.y<0 and 65535 or 0)
	part.update=retreat
	retreat(player,match,part)
end

local watching<const> = function(player,match,part)
	if not match.restart.active then leave_pitch_pose(player,match,part) end
end

local kneeling<const> = function(player,match,part)
	if player==match.owner then
		part.hold=part.hold-1
		if part.hold~=0 then return end
		match.restart.active=false
	elseif match.restart.active then return end
	pose(player,part,clips.rise,part.octant,leave_pitch_pose)
end

local kneel<const> = function(player,match,part)
	local slot<const> = player.side*11+player.slot+9
	player.graphic=kit.disappointed+part.octant+(((match.tick+match.field_clock+slot)&1)<<3)
	part.hold=clips.own_goal_hold
	part.update=kneeling
end

local stunned<const> = function(player,match,part)
	part.hold=part.hold-1
	if part.hold==0 then
		pose(player,part,clips.sink,part.octant,kneel)
	end
end

local defeated<const> = function(player,match,part)
	part.octant=((player.facing+16)&255)>>5
	player:stand(part.octant)
	if match.score.kind==routines.own_goal and player~=match.owner then
		part.update=watching
	else
		if player==match.owner then match.tracking.lock=player;match.tracking.locked=true end
		part.hold=13+(rng(match)&31)
		part.update=stunned
	end
end

return {finish=finish,travel=travel,chase=chase,play=play,pose=pose,return_home=return_home,defeated=defeated}
