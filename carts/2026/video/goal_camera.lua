local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local camera<const> = require('video/camera')
local routines<const> = require('rules/celebration')

-- 25554: the stopped ball is the camera target. The scorer supplies
-- the origin; the first of 64 steps is issued AFTER the field actors.
local centre<const> = {
	phase='physical',clock_source=clock.manual,frames=timeline.range(64),
	apply=function(match,frame)
		local turn<const> = frame+1
		local group<const>,tracking<const>,ball<const> = match.restart,match.tracking,match.ball
		ball.x=((group.from_x+turn*group.step_x)&0xffff0000)|(ball.x&65535)
		ball.y=((group.from_y+turn*group.step_y)&0xffff0000)|(ball.y&65535)
		tracking.angle=(group.from_angle+turn*group.step_angle)//65536
		tracking.focal=(group.from_focal+turn*group.step_focal)//65536
		if turn>16 then tracking.offset_y=64-turn end
	end,
}
local deferred<const> = {snap_to_start=false}

local follow_scorer<const> = function(match,scorer)
	local tracking<const>,kind<const> = match.tracking,match.score.kind
	tracking.lock,tracking.locked,tracking.offset_y=scorer,true,48
	match.restart.framing=(kind==routines.running or kind==routines.jumping) and 'sideline' or 'closeup'
end

local return_to_centre<const> = function(match,scorer)
	local group<const>,tracking<const> = match.restart,match.tracking
	group.framing=nil
	if match.score.kind~=routines.lineup then tracking.angle,tracking.focal=192,600 end
	match.ball.parked=true
	group.from_angle,group.from_focal=tracking.angle<<16,tracking.focal<<16
	group.from_x,group.from_y=scorer.x<<16,scorer.y<<16
	group.step_x,group.step_y=(-scorer.x)<<10,(0xe80-scorer.y)<<10
	group.step_angle,group.step_focal=(128-tracking.angle)<<10,(344-tracking.focal)<<10
	tracking.lock,tracking.locked=match.ball,true
	local timelines<const> = match.timelines
	if not timelines:get('goal_pan') then timelines:register('goal_pan',centre) end
	group.pan=timelines:play('goal_pan',deferred)
end

local frame_kickoff<const> = function(match)
	local tracking<const> = match.tracking
	match.restart.framing='kickoff'
	tracking.lock,tracking.locked,tracking.offset_x,tracking.offset_y=match.ball,true,0,0
end

local before_field<const> = function(match)
	local group<const>,tracking<const> = match.restart,match.tracking
	if group.framing=='closeup' then
		tracking.angle,tracking.focal=math.min(192,tracking.angle+2),math.min(600,tracking.focal+8)
	elseif group.framing=='kickoff' then
		tracking.angle,tracking.focal=math.max(128,tracking.angle-2),math.max(344,tracking.focal-8)
		if tracking.angle==128 and tracking.focal==344 then group.framing=nil end
	end
	-- 16c3e uses the previous line table. Only then publish the new lens.
	camera.follow(match)
	camera.latch(tracking)
end

local after_field<const> = function(match)
	local group<const>,tracking<const> = match.restart,match.tracking
	if group.framing=='sideline' then
		tracking.angle=math.min(192,tracking.angle+(match.scroll_y>=196 and 1 or 0))
		tracking.focal=math.min(600,tracking.focal+(group.raised and 4 or 0))
	end
	if group.pan and match.timelines:advance('goal_pan').ended then
		group.pan=nil
	end
end

return {follow_scorer=follow_scorer,return_to_centre=return_to_centre,frame_kickoff=frame_kickoff,
	before_field=before_field,after_field=after_field}
