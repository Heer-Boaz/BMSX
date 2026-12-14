local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local kit<const> = require('content/footballer_poses')

-- Discrete poses: {turns, offset within the chosen strip}. Compile the
-- holds to keyframes once; every participant has an independent playhead.
local pose_path<const> = {'celebration','pose'}
local strip<const> = function(poses,first)
	local keys<const> = {}
	local duration=0
	for i=first or 1,#poses do
		local pose<const> = poses[i]
		keys[#keys+1]={frame=duration,value=pose[2]}
		duration=duration+pose[1]
	end
	return {phase='physical',clock_source=clock.manual,frames=timeline.range(duration),
		tracks={{kind='value',interpolation='step',path=pose_path,keys=keys}}}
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

return {
	lineup_x=lineup_x,quartet_xy=quartet_xy,pace_variation=pace_variation,
	lineup_y=0x100,lineup_hold=68,own_goal_hold=420,
	slide_drag_turns=48,slide_lift=0x24d92, -- 24e0a: the latched animation PC is the initial vertical velocity
	jumping_laps=3,running_laps=4,
	partner_x=0x1100,partner_y=0x1500,leap_turns=24,leap_speed=0xd0000,gravity=0xe000,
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
		{7,2},{7,7},{7,8},{7,9},
	}),
	-- 24894 and 247ac: the jumping prop is cut short on landing.
	wave=strip({{1,0},{1,1},{1,2},{1,3},{1,4},{27,5},{1,4},{1,3},{1,2},{1,1},{10,0}}),
	jump=strip({{5,0},{5,1},{5,2},{5,3},{127,4}}),
	-- 173d4: the kneeling hold between these two strips ends on team release.
	sink=strip({{16,kit.skid_recovery}}),
	rise=strip({{8,kit.skid_recovery},{8,kit.skid_recovery+8}}),
}
