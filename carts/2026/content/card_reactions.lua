local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local kit<const> = require('content/footballer_poses')

-- 24448: one entry pose followed by a two-pose loop for yellow.
-- Red ends on the fourth drawing and holds it until the walk begins.
local yellow<const> = function(player,pose)
	player.graphic=(player.facing==192 and 0x4d4 or 0x4d1)+pose
end
local red<const> = function(player,pose)
	player.graphic=(player.facing==192 and 0x4db or 0x4d7)+pose
end

local protest_strip<const> = {[160]=0x4e7,[224]=0x4eb,[96]=0x4e3,[32]=0x4df}
local protest<const> = function(player,pose)
	player.graphic=protest_strip[player.facing]+pose
end

local reaction<const> = function(mode,show,poses)
	return {phase='physical',clock_source=clock.manual,playback_mode=mode,
		frames=timeline.build_frame_sequence(poses),apply=show}
end

-- 24542 counts the initial drawing as well as the wait counter.
local objection<const> = function(first,second,third,last)
	return reaction('once',protest,{
		{value=0,hold=first},{value=1,hold=second},{value=2,hold=third},{value=3,hold=last},
	})
end

-- 246f2: landing changes the player's motion as well as the drawing.
local trip<const> = function(player,cel)
	player.graphic=kit.knockdown+8*cel.pose+(((player.facing+16)&255)>>5)
end

return {
	-- 24706: stumbling spends 120 of the 180 post-dismissal turns on the pitch.
	walk_hold = 180, stumble_hold = 60,
	caution=reaction('once',yellow,{{value=0,hold=9}}),
	caution_idle=reaction('loop',yellow,{{value=1,hold=9},{value=2,hold=9}}),
	dismissal=reaction('once',red,{
		{value=0,hold=8},{value=1,hold=8},{value=2,hold=8},{value=3,hold=8},
	}),
	protests={'protest_1','protest_2','protest_3','protest_4'},
	protest_1=objection(46,9,37,8),
	protest_2=objection(43,8,31,8),
	protest_3=objection(40,9,41,9),
	protest_4=objection(31,9,45,8),
	trip=reaction('once',trip,{
		{value={pose=0},hold=5},{value={pose=1},hold=7},{value={pose=2},hold=7},
		{value={pose=3,grounded=true},hold=50},{value={pose=4,grounded=true},hold=8},
		{value={pose=5,grounded=true},hold=8},{value={pose=6,grounded=true},hold=8},
		{value={pose=7,grounded=true},hold=7},
	}),
}
