local rules<const> = require('rules/restarts')
local pitch<const> = require('rules/pitch')
local claim<const> = require('game/controls').claim
local geo<const> = require('game/geometry')
local nearest<const> = require('game/relations').nearest

-- 17dd6..17e78: defenders alternate to opposite sides of the
-- midpoint. The number of wall records depends on distance, not team size.
local begin<const> = function(match,restart)
	match.stop_x,match.stop_y=restart.x,restart.y -- 17dd6, after treatment
	local gx<const> = restart.side==0 and -pitch.goal_line or pitch.goal_line
	local h<const>,d<const> = geo.polar(gx-restart.x,0xe00-restart.y)
	restart.base = h
	local footballer<const> = nearest(match,restart.side,restart.x,restart.y)
	restart.taker=footballer;footballer.state_machines:dispatch('take_restart');footballer.place=0
	claim(match,footballer)
	local defenders<const> = rules.wall_size(d)
	if defenders>0 then
		local mx<const>,my<const> = (gx+restart.x)//2,(0xe00+restart.y)//2
		for n=defenders-1,0,-1 do
			local p<const>,found<const> = nearest(match,1-restart.side,mx,my)
			if not found then break end
			local x<const>,y<const> = geo.vector(h+192+((n&1)<<7),n<<7)
			p.aim_x,p.aim_y=mx+x//65536,my+y//65536
			p.state_machines:dispatch('join_wall');p.place=0
		end
	end
	for i=1,22 do
		local p<const> = match.players[i]
		if not p.is_goalkeeper and not p.assignment and not p.sent_off then p.place=1 end
	end
end
return {begin=begin}
