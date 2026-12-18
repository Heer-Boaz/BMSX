local camera<const> = require('video/camera')
local sprites<const> = require('video/pitch_sprites')
local art<const> = require('video/indexed')
local field<const> = require('video/field')
local stadium<const> = require('video/stadium')
local goal_mesh<const> = require('video/stadium_planes').goal_mesh
local images<const> = require('video/illustrations')
local rom<const> = require('bmsx/assets')
local s16<const> = require('game/words').signed16

-- 30f0/3184/31c2: store submitted composites in painter order, not
-- simulated actors or GPU packets (atlas addresses change between draws).
-- i16 fields load without sign; their readers apply s16.
struct replay_pose
	x: i16
	y: i16
	graphic: u16
	ink: u16
	width: u16
	height: u16
end
struct replay_picture
	back: u16
	span: u16
	scroll_x: i16
	scroll_y: i16
	raster_x: i16
	raster_y: i16
	split_y: i16
	angle: u8
	height: u8
	focal: u16
	crowd: u8
	merged: u8
	chroma: u8
	light: u8
	marker: u8
	variant: u8
end
-- A picture header is two pose records. When it starts at 8191 its
-- second half lives in the extra contiguous record instead of slot 0.
-- The cursor still charges both records against the 8192-slot ring.
bss poses: replay_pose[8193]

local merged<const>: *u8 = rom.bin_ic_replay_layers_addr
local append<const> = function(tape,graphic,ink,x,y,width,height,mirror)
	local pose<const>: *replay_pose = &poses[tape.cursor&8191]
	pose.x,pose.y,pose.graphic=x,y,graphic
	pose.ink=ink|(mirror and 0x8000 or 0)
	pose.width,pose.height=width,height
	tape.cursor=tape.cursor+1
	tape.merged=tape.merged+merged[graphic]
end

local record<const> = function(game)
	local tape<const> = game.replay
	tape.live=false
	if game.tick<0 or game.result or game.shootout or game.piet.player or (game.special and game.special.light==0) then return end
	-- 17062..1706C includes the goal and ten following pictures.
	-- The cabinet records after advance has incremented the field tick.
	if game:has_tag('goal_break') and game.tick-1-game.restart.goal_tick>10 then return end
	tape.live=true
	local frame<const>: *replay_picture = &poses[tape.cursor&8191]
	frame.back=tape.cursor-tape.last
	tape.last=tape.cursor
	tape.cursor=tape.cursor+2
	local lens<const> = game.tracking
	frame.scroll_x,frame.scroll_y=game.scroll_x,game.scroll_y
	frame.raster_x,frame.raster_y,frame.split_y=lens.raster_x,lens.raster_y,lens.split_y
	frame.angle,frame.height,frame.focal=lens.projected_angle,lens.projected_height,lens.projected_focal
	frame.crowd,frame.chroma=game.crowd.frame,game.chroma
	frame.light=game.special and game.special.light or 128
	frame.marker=game.highlight
	tape.merged=0
	frame.variant=sprites.compose(game,tape,append)
	frame.merged=tape.merged
	frame.span=tape.cursor-tape.last
end

-- 1021C limits the decision to 210 pictures. FED0 instead plays from
-- the oldest complete picture still in RAM, even on a sparse pitch.
local select_start<const> = function(tape)
	-- A baked stance costs one BMSX pose but three original records.
	-- Keep the playback window independent of how art was packed.
	local index,sum,remaining,space=tape.last,0,210,8191
	local first
	while index>=0 do
		local frame<const>: *replay_picture = &poses[index&8191]
		space=space-frame.span-frame.merged
		if space<0 then break end
		first=index
		sum=sum+frame.marker
		remaining=remaining-1
		if remaining==0 and sum<0xa0 then return end
		if frame.back>space then break end
		index=index-frame.back
	end
	if sum>=0xa0 then return first end
end

local advance<const> = function(index)
	local frame<const>: *replay_picture = &poses[index&8191]
	return index+frame.span,frame.marker
end

local rewind<const> = function(index)
	local frame<const>: *replay_picture = &poses[index&8191]
	return index-frame.back
end

local draw_poses<const> = function(batch,index)
	local frame<const>: *replay_picture = &poses[index&8191]
	for i=index+2,index+frame.span-1 do
		local pose<const>: *replay_pose = &poses[i&8191]
		art.draw(batch,pose.graphic,pose.ink&32767,s16(pose.x),s16(pose.y),pose.width,pose.height,pose.ink&32768~=0)
	end
	return frame.variant
end

local wipe<const> = function(match,batch)
	local size<const> = match.replay.cover
	if size==0 then return end
	if size>0 then
		local w<const>,h<const> = size*8, math.min(112,size*8)
		batch:rect(160-w,112-h,160+w,112+h,0xff000000)
	else
		local w<const>,h<const> = -size*8, math.max(0,(-size-6)*8)
		if h>0 then
			batch:rect(0,0,320,h,0xff000000)
			batch:rect(0,224-h,320,224,0xff000000)
		end
		if h<112 then
			batch:rect(0,h,w,224-h,0xff000000)
			batch:rect(320-w,h,320,224-h,0xff000000)
		end
	end
end

local draw<const> = function(match,batch)
	local tape<const> = match.replay
	local frame<const>: *replay_picture = &poses[tape.head&8191]
	local view<const> = tape.view
	local lens<const> = view.tracking
	view.scroll_x,view.scroll_y=s16(frame.scroll_x),s16(frame.scroll_y)
	lens.raster_x,lens.raster_y,lens.split_y=s16(frame.raster_x),s16(frame.raster_y),s16(frame.split_y)
	lens.angle,lens.height,lens.focal=frame.angle,frame.height,frame.focal
	camera.latch(lens)
	view.crowd.frame=frame.crowd
	art.cycle(frame.chroma)
	art.lighting(frame.light)
	field.draw(view,batch,false)
	stadium.project_goals(view)
	local variant<const> = draw_poses(batch,tape.head)
	goal_mesh(batch,variant,stadium.posts)
	if match:has_tag('replay_skippable') then images.panel(batch,rom.image_replay_addr,8,8,96,32,0) end
	wipe(match,batch)
end

return {record=record,select_start=select_start,advance=advance,rewind=rewind,draw=draw,draw_poses=draw_poses,wipe=wipe}
