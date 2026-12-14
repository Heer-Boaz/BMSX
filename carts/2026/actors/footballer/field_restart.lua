local restart_kind<const> = require('rules/restart_kind')
local field_kit<const> = require('content/footballer_poses')
local timing<const> = require('content/action_timing')
local possession<const> = require('services/possession')
local set<const> = require('game/set_piece_actor')
local pose<const> = require('actors/footballer/pose')
local throw_in<const> = require('content/throw_in')
local ball_flags<const> = require('rules/ball_flags')
local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance
local pass<const> = require('game/kick').pass_to
local wait<const> = coroutine.yield
local directions<const>: *u16 = require('rules/field_input').directions
rodata corner_facing: u8[] = {96,32,160,224}

local release_throw<const> = function(taker)
	local match<const> = taker.scene.members.match
	local ball<const> = match.ball
	local dx<const>,dy<const> = geo.vector(taker.facing,1)
	ball.parked=false
	pass(match,taker,taker.x+dx//32,taker.y+dy//32,32)
	ball.flags=ball.flags|ball_flags.reentering
end

-- The whistle clears match.set_piece before the ball leaves the hands.
-- The throw therefore belongs to the player, not the restart controller.
local deliver_throw<const> = function(taker,match)
	local timelines<const> = taker.timelines
	if not timelines:get('throw_in') then
		timelines:register('throw_in',throw_in.delivery)
		taker:on({event='release_throw',handler=release_throw})
	end
	set.whistle(match)
	local clip<const> = timelines:play('throw_in')
	repeat
		wait()
		timelines:advance('throw_in')
	until clip.ended
	taker.throw_strip=nil
end

local aim<const> = function(taker,match,restart,throwing,heading)
	local human<const> = match.teams[taker.side].count>0
	local remaining=human and 239 or 59
	repeat
		if human then
			taker.facing=heading
			if throwing then
				local steer<const> = (taker.command>>2)&3
				if steer~=3 then taker.facing=(heading+(steer==2 and -32 or 32)*(heading==192 and -1 or 1))&255 end
			else
				local dir<const> = directions[taker.command&15]
				if dir<256 then
					local delta<const> = ((dir-heading+128)&255)-128
					if delta~=0 and delta~=-128 then taker.facing=(heading+(delta<0 and -16 or 15))&255 end
				end
			end
		elseif remaining==29 then
			if throwing then
				local dx<const>,dy<const> = geo.vector(heading+2*((rng(match)&63)-32),1)
				local receiver<const> = set.pick(match,taker.side,taker.x+dx//32,taker.y+dy//32,taker)
				local dir<const> = geo.polar(receiver.x-taker.x,receiver.y-taker.y)
				local delta<const> = ((dir-heading+128)&255)-128
				taker.facing=(heading+math.max(-32,math.min(32,delta)))&255
			else taker.facing=(heading+((rng(match)%3)-1)*16)&255 end
		end
		if throwing then throw_in.overhead(taker)
		else taker:stand(((taker.facing+16)&255)>>5) end
		wait()
		if restart.presentation.ended then
			if human and taker.command&48~=48 then break end
			remaining=remaining-1
		end
	until remaining<0
end

-- Tasks 09 and 0a share the run to the flag, but not the ball position,
-- directional input, release tick or follow-through.
local take<const> = function(taker,match,restart)
	local camera<const>,ball<const> = match.tracking,match.ball
	local throwing<const> = restart.kind==restart_kind.throw_in
	local heading<const> = throwing and (restart.y>=0xe80 and 192 or 64) or corner_facing[restart.quadrant]
	possession.claim_for_restart(match,taker);camera.lock=taker;camera.locked=true
	taker.fx=(taker.x<<16)|(taker.x<0 and 65535 or 0);taker.fy=(taker.y<<16)|(taker.y<0 and 65535 or 0)
	taker.action,taker.idle,taker.overlay,taker.turn_graphic,taker.kick_graphic=0,0,0,0,0;taker.boost=0
	set.approach(match,taker,restart.x,restart.y,heading,taker.walk*2)
	camera.offset_y=taker.y>0xe80 and -40 or 0
	if throwing then
		ball.x=(taker.x<<16)|(ball.x&65535);ball.y=(taker.y<<16)|(ball.y&65535);ball.z=(448<<16)|(ball.z&65535)
		taker.x,taker.y=taker.fx//65536,taker.fy//65536
		ball.parked=true
	else
		camera.offset_x=(restart.y>0xe80 and 88 or 128)*(restart.x>0 and -1 or 1)
		local dx<const>,dy<const> = geo.vector(heading,1)
		ball.x=((restart.x+dx//256)<<16)|(ball.x&65535);ball.y=((restart.y+dy//256)<<16)|(ball.y&65535)
		ball.z=ball.z&65535
	end
	ball.speed,ball.vz=0,0;taker.moving=false;taker.layer3=0
	aim(taker,match,restart,throwing,heading)
	if throwing then
		deliver_throw(taker,match)
	else
		local dx<const>,dy<const> = geo.vector(taker.facing,1)
		pass(match,taker,ball.x//65536+dx//16,ball.y//65536+dy//16,48)
		ball.flags=ball.flags|ball_flags.reentering;set.whistle(match)
		pose.start(taker,field_kit.pass,timing.restart_kick)
		repeat taker:publish_pose();wait();pose.advance(taker) until taker.action==0
	end
	taker:stand(((taker.facing+16)&255)>>5)
	for i=1,30 do wait() end
	taker.set_task=nil;taker.place=0;taker.target=taker.facing;taker.task=0;taker.remaining=0
end
return {take=take}
