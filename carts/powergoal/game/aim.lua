local vector<const> = require('game/geometry').vector
local s16<const> = require('game/words').signed16

-- 108e2/1091a. One shared aim control block, not a series of screen points.
-- Actor publishes angle/input; the later worker latches what it drew before
-- changing the radius or draining the twelve marks. Presentation can skip ticks.
local start<const> = function(g,x,y,angle,time)
	g.x,g.y,g.angle,g.radius=x,y,angle,0
	g.period=time // 12
	g.countdown,g.lit=g.period,12
	g.tracking,g.growing,g.active,g.first=true,true,true,true
end

local advance<const> = function(m)
	local g<const> = m.aim
	g.draw=false
	if not g.active then return end
	local owner<const> = m.ball.owner
	local controller<const> = (m.selected==owner and m.teams[owner.side].human) and 0 or 0xffff
	if g.first then g.controller,g.first=controller,false end
	if g.tracking or (m.tick & 1)==0 then
		if g.tracking then g.heading=g.angle end
		g.dx,g.dy=vector(g.heading,g.radius)
		g.draw_x,g.draw_y,g.draw_lit,g.draw=g.x,g.y,g.lit,true
		local c<const> = g.controller
		g.first_id=(((c & 0xff00) | ((c*2) & 255))+0x223) & 0xffff
		if s16(c)<0 then g.controller=controller end
		g.other_id=(((g.controller & 0xff00) | ((g.controller*2) & 255))+0x223) & 0xffff
	end
	if g.tracking then
		g.radius=g.radius+4
		if g.radius>128 then g.radius,g.growing=128,false end
	else
		g.radius=g.radius-4
		if g.radius<=0 then g.active=false; return end
	end
	if not g.growing then
		local expired<const> = s16(g.countdown)<=1
		g.countdown=(g.countdown-1) & 0xffff
		if expired then
			local last<const> = s16(g.lit)<=1
			g.countdown,g.lit=g.period,(g.lit-1) & 0xffff
			if last then g.tracking=false end
		end
	end
end

return {start=start,advance=advance}
