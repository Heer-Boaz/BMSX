local views<const> = require('content/field_views')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local camera<const> = require('video/camera')
local portrait<const> = require('game/captain_portrait')
local keeper<const> = require('content/goalkeeper_poses')
local rules<const> = require('rules/penalty_kick')
local reaction<const>: *u8 = rules.reaction_ticks
local publish_zoom<const> = require('content/goal_presentation').publish_zoom
local slide<const> = require('content/announcements').slide

-- 2cfe0: palette task 34 reveals the pair in three-turn steps.
-- The first visible step skips level seven; the last lasts two turns.
local reveal<const> = {kind='value',interpolation='step',path={'whiteout'},keys={
	{frame=0,value=8},{frame=4,value=6},{frame=7,value=5},{frame=10,value=4},
	{frame=13,value=3},{frame=16,value=2},{frame=19,value=1},{frame=21,value=0},
}}

-- Frame zero is the handoff from the previous state. The first field
-- turn advances to frame one, including when both cameras share a channel.
local opening<const> = {
	phase='physical', clock_source=clock.manual, frames=timeline.range(173),
	tracks={reveal,{kind='event', keys={
		{frame=1, event='penalty_music', direction='forward'},
		{frame=69, event='penalty_voice', direction='forward'},
	}}},
	apply=function(match, frame)
		local kick<const> = match.shootout
		if frame>=2 and frame<78 then
			local view<const> = match.tracking
			view.angle,view.focal = 2*(frame-1),128+4*(frame-1)
			camera.latch(view)
		elseif frame>=78 and frame<126 then
			match.scroll_y = 125-frame
		elseif frame>=126 then
			match.scroll_y = frame-125
		end
		if frame>=31 and frame<152 then
			kick.penalty_slide = (kick.side==0 and 1 or -1)*slide(frame-31)
		else
			kick.penalty_slide = nil
		end
		-- 2cde4 opens the shared board pivot one axis at a time.
		-- The first vertical step coincides with the last horizontal one.
		if not kick.single_side and frame>=77 and frame<=107 then
			kick.board_scale_x=math.min(256,1+16*(frame-76))
			kick.board_scale_y=math.min(256,1+16*math.max(0,frame-91))
		end
	end,
}

local next_pair<const> = {
	phase='physical', clock_source=clock.manual, frames=timeline.range(49),
	tracks={reveal},
	apply=function(match, frame) match.scroll_y=frame end,
}

-- 2d104 / 1d236: PF3 latches the vertical origin one turn before
-- horizontal scroll and both fetch strides. The flipped page seam is
-- at column 288; row 489 is seven texels above the packed pivot (496).
local project_net<const> = function(view,kick)
	if view.raster_y>=48 then
		kick.pending_step,kick.net_step=nil,nil
		return
	end
	kick.net_u,kick.net_step=kick.pending_u,kick.pending_step
	-- 0x200,0x400 relative to the field origin and 16-row lead-in.
	local scale<const>,sx<const>,sy<const> = camera.project_relative(view,(32-view.pending_x)<<4,(48-view.raster_y)<<4,0)
	local step<const> = 65536//math.max(256,(scale<<8)//0x2594d)
	kick.pending_step=step
	-- Horizontal scroll resolves 1/64 texel before ten fetch steps.
	kick.pending_u=252-(((150-sx)*step)&~3)-10*step
	kick.net_v=-7*256-2-(240-sy)*((step&~1)-2)
end

-- 18fa8/19094: the camera chooses a side on the keeper's reaction
-- turn, even when a human keeper has not yet committed to a dive.
local follow_shot<const> = function(match,kick)
	local delay<const> = reaction[kick.target]
	if kick.flight_age<delay then return end
	if kick.flight_age==delay then
		local direction<const> = kick.goalkeeper.penalty.dive_direction
		local dive<const> = direction==2 and 1 or (direction==1 and 2 or 0)
		local aim<const> = kick.target&3
		local net<const> = kick.power==rules.full_power or (kick.power>rules.weak_power and aim~=dive)
		local side<const> = net and aim or dive
		kick.pan_x=side==1 and 80 or (side==2 and -16 or 32)
		kick.pan_y=net and 24 or 48
	end
	local x<const>,y<const> = match.scroll_x,match.scroll_y
	if x~=kick.pan_x then match.scroll_x=x+(x<kick.pan_x and 2 or -2) end
	if y~=kick.pan_y then match.scroll_y=y+(y<kick.pan_y and 4 or -4) end
end

-- 190fa: the camera leaves the taker over 45 turns. At the keeper
-- end it only has to clear the net. The initial field cut has no pair.
local leave_pair<const> = function(match,frame)
	if match.shootout.kicks==0 or frame>=45 then return end
	if match.scroll_y>48 then match.scroll_y=match.scroll_y-1
	elseif match.scroll_y<48 then match.scroll_y=math.min(48,match.scroll_y+2) end
end

-- 1879a / 195b6: both teams react when the taker reads the result.
-- The HUD shows it one turn later; the taker's strip waits sixty.
local react<const> = function(match,age,first,winning_side)
	if age < -59 then return end
	local pads<const> = match.cup.pads
	for port=0,1 do
		local pad<const> = pads[port]
		if pad.actor then
			portrait.update(match.timelines,pad,pad.side==winning_side and 'win' or 'loss')
		end
	end
	if age==0 or age==8 or age==16 then match.shootout.shooter_pose=first+(age>>3) end
end

-- 1922c / 7022: task 34 drives the field transition in four-turn
-- steps. A series uses its own transition between pairs instead.
local cover<const> = function(match,age)
	if age>=0 and match.shootout.single_side then match.whiteout=math.min(8,age >>> 2) end
end

-- 1914A: the covered field comes back one turn after the fade.
-- 193AA waits another turn for the camera before spotting a scored kick.
local goal<const> = {
	phase='physical', clock_source=clock.manual, frames=timeline.range(61+213),
	tracks={{kind='event', keys={
		{frame=61, event='release_penalty_net', direction='forward'},
	}}},
	apply=function(match, frame)
		cover(match,frame-211)
		if frame>=61 and frame<=193 then publish_zoom(match.score,frame-61) end
		-- 189b8: a standing keeper sinks to the ground as the net
		-- releases. A keeper already in flight completes the dive.
		local age<const> = frame-61
		if age>=0 and age<=48 and age&7==0 then
			local stance<const> = match.shootout.goalkeeper.penalty
			if stance.takeoff==0 then
				stance.sprite=keeper.penalty_conceded+(age>>3)
			end
		end
		react(match,frame-121,0x155d,match.shootout.side)
	end,
}

local miss<const> = {
	phase='physical', clock_source=clock.manual, frames=timeline.range(1+212),
	tracks={{kind='event', keys={
		{frame=1, event='penalty_fade', direction='forward'},
		{frame=30, event='penalty_miss_pan', direction='forward'},
	}}},
	apply=function(match,frame)
		local kick<const> = match.shootout
		cover(match,frame-151)
		react(match,frame-kick.miss_reaction,0x1560,1-kick.side)
	end,
}

-- 19388 starts the reveal immediately; 19200 waits thirty turns
-- for the keeper and field before the same 40000004 command.
local field_reveal<const> = function(delay)
	local keys<const> = {{frame=0,value=8}}
	for i=1,7 do keys[i+1]={frame=delay+4*i,value=7-i} end
	return {kind='value',interpolation='step',path={'whiteout'},keys=keys}
end

return {
	opening=opening, next_pair=next_pair, goal=goal, follow_shot=follow_shot, project_net=project_net,
	-- 2cee4: only the paid series skips the first 45 turns.
	change_ends={
		phase='physical', clock_source=clock.manual, frames=timeline.range(47),
		apply=function(match,frame)
			leave_pair(match,frame)
			-- 2ceec: paid entry is already white from the referee.
			if frame>=4 and frame<=25 then match.whiteout=(frame-1)//3 end
		end,
		tracks={{kind='event', keys={
			{frame=1, event='penalty_cut', direction='forward'},
			{frame=46, event='silence_cheer', direction='forward'},
		}}},
	},
	paid_entry={frame_count=2},
	prompts={
		phase='physical', clock_source=clock.manual, playback_mode='loop',
		frames=timeline.range(60),
		apply=function(match,frame) match.shootout.show_prompts=frame>=15 end,
	},
	series_goal={frame_count=241},
	series_miss={frame_count=121},
	miss=miss,
	verdict={
		phase='physical', clock_source=clock.manual, frames=timeline.range(112),apply=leave_pair,
		tracks={{kind='event', keys={{frame=60, event='penalty_whistle', direction='forward'}}}},
	},
	keeper_return={
		phase='physical',clock_source=clock.manual,frames=timeline.range(59),
		-- 192F6 / 19200 / 1921A: field tasks resume before the fade.
		-- Two turns to hand over, thirty turning, ten before 28CA clears.
		apply=function(match,frame)
			if frame==32 then match.tracking.lens_target=views.play end
		end,
		tracks={
			field_reveal(30),
			{kind='tag',name='penalty_return',tag='defer_whistle',start={frame=0},['end']={frame=42}},
		},
	},
	kickoff={
		phase='physical', clock_source=clock.manual, frames=timeline.range(186),
		tracks={field_reveal(0),{kind='event',keys={
			{frame=104,event='kickoff_voice',direction='forward'},
			{frame=140,event='signal_kickoff',direction='forward'},
		}}},
		apply=function(match,frame)
			if frame>=64 then
				match.score.caption=2
				match.score.slide=(match.set_piece.side==0 and 1 or -1)*slide(frame-64)
			end
		end,
	},
}
