local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local pair<const> = require('actors/footballer/ball_pose').show

-- Six aim directions. Each strip has four body drawings and two
-- separate ball drawings, always submitted without the team palette.
local strips<const> = {0x1528,0x152e,0x1534,[5]=0x153a,[6]=0x1540,[7]=0x1546}
local overhead<const> = function(player)
	local octant<const> = ((player.facing+16)&255)>>5
	local base<const> = strips[octant]
	pair(player,base,base+4,1)
	player.throw_strip=base
end

local show<const> = function(player,pose)
	local body<const> = player.throw_strip+pose
	if pose<2 then pair(player,body,body+4,player.facing>=128 and 255 or 1)
	else pair(player,body,0,0) end
end

-- The ball composite disappears a turn before the live ball is released.
local delivery<const> = {
	phase='physical',clock_source=clock.manual,
	frames=timeline.build_frame_sequence({
		{value=0,hold=4},{value=1,hold=4},{value=2,hold=4},{value=3,hold=30},
	}),
	tracks={{kind='event',keys={{frame=9,event='release_throw',direction='forward'}}}},
	apply=show,
}
return {overhead=overhead,delivery=delivery}
