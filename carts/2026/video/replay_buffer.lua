local camera<const> = require('video/camera')
local sprites<const> = require('video/pitch_sprites')
local art<const> = require('video/indexed')
local field<const> = require('video/field')
local stadium<const> = require('video/stadium')
local goal_mesh<const> = require('video/stadium_planes').goal_mesh
local images<const> = require('video/illustrations')
local rom<const> = require('bmsx/assets')

-- 30f0/3184/31c2: store submitted composites in painter order, not
-- simulated actors or GPU packets (atlas addresses change between draws).
struct replay_pose
	x: i16
	y: i16
	graphic: u16
	ink: u16
	width: u16
	height: u16
end
struct replay_picture
	first: word
	count: u16
	scroll_x: i16
	scroll_y: i16
	raster_x: i16
	raster_y: i16
	split_y: i16
	angle: u16
	height: u16
	focal: u16
	crowd: u16
	chroma: u8
	light: u8
	marker: u8
	variant: u8
end
bss poses: replay_pose[8192]
bss pictures: replay_picture[210]

local append<const> = function(tape,graphic,ink,x,y,width,height,mirror)
	local pose<const>: *replay_pose = &poses[tape.cursor&8191]
	pose.x,pose.y,pose.graphic=x,y,graphic
	pose.ink=ink|(mirror and 0x8000 or 0)
	pose.width,pose.height=width,height
	tape.cursor=tape.cursor+1
end

local record<const> = function(game)
	local tape<const> = game.replay
	tape.live=false
	if game.tick<0 or game.result or game.shootout or game.piet.player or (game.special and game.special.light==0) then return end
	if game:has_tag('goal_break') and game.tick-game.restart.goal_tick>10 then return end
	tape.live=true
	tape.last=tape.last+1
	tape.first=math.max(tape.first,tape.last-209)
	local frame<const>: *replay_picture = &pictures[tape.last%210]
	local lens<const> = game.tracking
	frame.scroll_x,frame.scroll_y=game.scroll_x,game.scroll_y
	frame.raster_x,frame.raster_y,frame.split_y=lens.raster_x,lens.raster_y,lens.split_y
	frame.angle,frame.height,frame.focal=lens.projected_angle,lens.projected_height,lens.projected_focal
	frame.crowd,frame.chroma=game.crowd.frame,game.chroma
	frame.light=game.special and game.special.light or 128
	frame.marker=game.highlight
	frame.first=tape.cursor
	frame.variant=sprites.compose(game,tape,append)
	frame.count=tape.cursor-frame.first
	-- Each picture also occupied two records in the board's circular RAM.
	tape.cursor=tape.cursor+2
	while tape.cursor-pictures[tape.first%210].first>=8192 do tape.first=tape.first+1 end
end

local draw_poses<const> = function(batch,index)
	local frame<const>: *replay_picture = &pictures[index%210]
	for i=frame.first,frame.first+frame.count-1 do
		local pose<const>: *replay_pose = &poses[i&8191]
		art.draw(batch,pose.graphic,pose.ink&32767,pose.x,pose.y,pose.width,pose.height,pose.ink&32768~=0)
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
	local frame<const>: *replay_picture = &pictures[tape.head%210]
	local view<const> = tape.view
	local lens<const> = view.tracking
	view.scroll_x,view.scroll_y=frame.scroll_x,frame.scroll_y
	lens.raster_x,lens.raster_y,lens.split_y=frame.raster_x,frame.raster_y,frame.split_y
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

local marker<const> = function(index) return pictures[index%210].marker end
return {record=record,marker=marker,draw=draw,draw_poses=draw_poses,wipe=wipe}
