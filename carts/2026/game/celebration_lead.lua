local actor<const> = require('game/celebration_performer')
local motion<const> = require('game/celebration_motion')
local clips<const> = require('content/celebrations')
local kit<const> = require('content/footballer_poses')
local routines<const> = require('rules/celebration')
local rng<const> = require('game/random').advance
local s16<const> = require('game/words').signed16
local lineup_x<const>: *u16 = clips.lineup_x
local travel<const> = actor.travel

local finish<const> = actor.finish
local duet<const> = require('actors/celebration/duet')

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

local end_slide<const> = function(player,match,part)
	match.restart.raised=false
	finish(player,match,part)
end

local start_slide<const> = function(player,match,part)
	local left<const> = player.route.vx<0
	part.base=left and kit.slide_left or kit.slide_right
	player.facing=left and 64 or 32
	player.route.vy=clips.slide_lift
	actor.play(player,part,clips.slide,end_slide)
end

local solo<const> = function(player,match,part)
	actor.pose(player,part,clips.solo,player.route.vx<0 and kit.solo_left or kit.solo_right,finish)
end

local at_rail<const> = function(player,match,part)
	local group<const> = match.restart
	group.raised=true
	if match.score.kind==routines.quartet then
		group.x,group.y=0x100*part.sign,0x1a00
		travel(player,match,part,quartet_arrival,group.x,0x1b60,28)
	else
		group.x,group.y=0xb00*part.sign,0x1980
		travel(player,match,part,duet.start,-0xa00*part.sign,0x1b60,28)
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
		if kind~=routines.quartet then group.wide=2 end
		-- 24b28..24b82: the chosen partner gets one turn's head start.
		if group.partner then part.update=sideline;return end
		sideline(player,match,part)
	end
end

return {begin=begin,lineup=lineup,quartet_arrival=quartet_arrival}
