local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local motion<const> = require('game/celebration_motion')
local kit<const> = require('content/footballer_poses')

local sample<const> = function(player, offset, strip, evaluation)
	if strip.move then strip.move(player, evaluation.frame) end
	if strip.prop then player.prop = player.celebration.prop + offset
	else player.graphic = player.celebration.base + offset end
end

local strip<const> = function(poses, first, prop, move, laps)
	local sequence<const> = {}
	for i = first or 1, #poses do
		local pose<const> = poses[i]
		sequence[#sequence + 1] = { hold = pose[1], value = pose[2] }
	end
	return {
		phase = 'physical', clock_source = clock.manual,
		frames = timeline.build_frame_sequence(sequence), repetitions = laps,
		params = { prop = prop, move = move }, apply = sample,
	}
end

-- 247b6/248ac: the prop is a separate track. The body follows a
-- distance-based stride or a ballistic arc, not the prop's frame rate.
local wave_step<const> = function(player)
	motion.stride(player,28,kit.lap,80)
	player.x=player.x+player.celebration.dx
end

local jump_speed<const> = 16
local jump_turns<const> = 2*jump_speed+1
local jump_step<const> = function(player,frame)
	local turn<const> = frame+1
	local height<const> = turn*(jump_turns-turn) >>> 1
	local pose<const> = turn>jump_speed+1 and 16 or 8
	player.z,player.draw_z=height,height
	player.graphic=kit.lap+pose+(((player.facing+16)&255)>>5)
	player.x=player.x+player.celebration.dx
end

-- The horizontal step is truncated once, at takeoff. The final snap
-- to the partner's mark belongs to the landing, not to the airborne clip.
local leap_turns<const> = 24
local leap<const> = function(player,frame)
	local part<const>,turn<const> = player.celebration,frame+1
	player.x=(part.launch_x+part.vx*turn) >>> 16
	player.y=(part.launch_y+part.vy*turn) >>> 16
	local height<const> = (0xd0000*turn-0xe000*(turn*(turn-1) >>> 1)) >>> 16
	player.z,player.draw_z,player.graphic=height,height,part.base
end

-- 24dde: retain the subpixel velocity from the run. Only the sliding
-- part moves the mark chased by the other players.
local slide_drag_turns<const> = 48
local slide_step<const> = function(player,frame)
	if frame>slide_drag_turns then return end
	local group<const> = player.scene.members.match.restart
	if frame==slide_drag_turns then group.raised=true;return end
	local route<const> = player.route
	route.fx,route.fy=route.fx+route.vx,route.fy+route.vy
	route.vx,route.vy=route.vx-(route.vx >>> 5),route.vy-(route.vy >>> 5)
	player.x,player.y=route.fx >>> 16,route.fy >>> 16
	group.x,group.y=player.x,player.y
end

-- 2498a: the scorer already held the opening pose at the meeting point.
local quartet<const> = {
	{30,0},{50,0},{5,1},{5,2},{5,3},{5,4},{5,3},{5,2},
	{50,0},{5,1},{5,2},{5,3},{5,4},{5,3},{5,2},{50,0},{5,1},{5,2},{5,3},{60,4},
}

-- 24f0a, 25370 and 25172. Floor marks are mirrored for the other team.
rodata lineup_x: i16[] = {0,208,-208,416,-416,624,-624,832,-832,1040,-1040}
rodata quartet_xy: u16[] = {592,6464,416,6144,112,6352,1,6432}
rodata pace_variation: i16[] = {-2,-1,0,1,2,-2,-1,0,1,2,-2,-1,0,1,2,0}

local clips<const> = {
	lineup_x=lineup_x,quartet_xy=quartet_xy,pace_variation=pace_variation,
	lineup_y=0x100,lineup_hold=68,own_goal_hold=420,
	slide_lift=0x24d92, -- 24e0a: the latched animation PC is the initial vertical velocity
	jumping_laps=3,
	partner_x=0x1100,partner_y=0x1500,leap_turns=leap_turns,
	leap={phase='physical',clock_source=clock.manual,frames=timeline.range(leap_turns),apply=leap},
	-- 24eae: DBRA counts include the turn that issues the pose.
	late_lead=strip({{9,0},{61,1},{16,2},{16,3},{16,4},{16,5},{16,6},{106,7},{8,8},{8,9},{8,10}}),
	-- 24954 and 249d2
	solo=strip({
		{25,1},{12,0},{12,1},{12,0},{12,1},{12,2},{12,1},{12,2},{12,1},
		{6,0},{6,1},{6,2},{6,1},{6,0},{6,1},{6,2},{6,1},{12,2},{12,1},{12,2},{12,3},{8,5},{93,6},
	}),
	lineup=strip({{5,3},{5,4},{12,5},{4,4},{4,3},{5,3},{5,4},{12,5},{4,4},{4,3},{5,3},{5,4},{120,5},{4,4},{4,3}}),
	quartet=strip(quartet),quartet_lead=strip(quartet,2),
	-- 249b4 and 24d90
	pair=strip({{85,2},{5,3},{8,4},{5,3},{7,2},{5,3},{8,4},{5,3},{7,2},{5,3},{120,4}}),
	slide=strip({
		{8,0},{88,1},{7,2},{34,3},{4,4},{4,5},{18,6},{4,5},{4,4},{18,3},
		{4,4},{4,5},{18,6},{4,5},{4,4},{18,3},{4,4},{4,5},{70,6},{4,5},{4,4},{20,3},
		-- 24dde consumes the seventh turn of the last cel on the run home.
		{7,2},{7,7},{7,8},{6,9},
	},1,false,slide_step),
	-- 24894 and 247ac: the last prop drawing lasts until landing.
	wave=strip({{1,0},{1,1},{1,2},{1,3},{1,4},{27,5},{1,4},{1,3},{1,2},{1,1},{10,0}},1,true,wave_step,4),
	jump=strip({{5,0},{5,1},{5,2},{5,3},{jump_turns-20,4}},1,true,jump_step),
	-- 173d4: the kneeling hold between these two strips ends on team release.
	sink=strip({{16,kit.skid_recovery}}),
	rise=strip({{8,kit.skid_recovery},{8,kit.skid_recovery+8}}),
}

-- Task 47 (24A2C): authored delays accumulate from the start of the
-- lead pose. The terrace starts with the first beat, not on approach.
local rhythm<const> = function(delays,accent)
	local keys<const> = {{frame=delays[1],event='celebration_terrace',direction='forward'}}
	local frame=0
	for i=1,#delays do
		frame=frame+delays[i]
		keys[i+1]={frame=frame,event=i>=accent and 'celebration_accent' or 'celebration_beat',direction='forward'}
	end
	return {{kind='event',keys=keys}}
end
clips.quartet_lead.tracks=rhythm({65,80,80},1)
clips.solo.tracks=rhythm({25,24,24,24,24,12,12,12,12,24,24},11)
clips.lineup_lead={
	phase='physical',clock_source=clock.manual,frames=clips.lineup.frames,
	params=clips.lineup.params,apply=sample,tracks=rhythm({10,30,30},3),
}

return clips
