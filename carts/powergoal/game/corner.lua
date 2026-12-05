local ball<const> = require('game/ball')
local sound<const> = require('audio/match').request
local s16<const> = require('game/words').signed16
local voice<const>: *u16 = require('game/rom_data').corner_voice

-- State 4 / d160. Remember the crossing, NOT the future position of the
-- rolling ball. The selected taker does not own it until he has arrived.
local award<const> = function(m,x,y)
	local b<const> = m.ball
	ball.release(b,b.owner)
	b.flags=b.flags | 0x820
	m.phase,m.taker,m.corner_focus='corner',nil,nil
	m.restart_side=1-b.owner.side
	m.corners[m.restart_side]=(m.corners[m.restart_side]+1) & 0xffff
	m.corner_quadrant=(x<0 and 1 or 0)+(y<=0x1000 and 2 or 0)
	m.spot_x,m.spot_y=x<0 and 0xe440 or 0x1bc0,y<=0x1000 and 0x2c0 or 0x1d40
	m.corner_request,m.restart_due=0xd300,m.tick+1
end

-- Original match slot, AFTER the ball. d300 scans ten distance scratch
-- words, but only the first NINE slots can win; ties keep the earlier slot.
local dispatch<const> = function(m)
	if m.tick~=m.restart_due then return end
	if m.corner_request==0xd300 then
		local t<const> = m.teams[m.restart_side]
		local taker,best=t[0],0xffff
		for i=0,9 do
			local a<const> = t[i]
			local d=0xffff
			if a.flags~=0 then
				local x<const>,y<const> = s16(a.x-m.spot_x),s16(a.y-m.spot_y)
				d=(x*x+y*y) >> 16
			end
			a.spot_distance=d
			if i<9 and s16(a.flags)>0 and d<best then best,taker=d,a end
		end
		if s16(taker.flags)<=0 then m.restart_due=m.tick+1; return end
		m.taker,m.restart_due,m.corner_request=taker,m.tick+30,0xd400
		sound(m,0x71)
	else
		local a<const> = m.taker
		m.corner_focus=a
		if (a.flags & 0x8000)~=0 or s16(a.height)>0 then m.restart_due=m.tick+1; return end
		a.pending,a.action=a.pending | 1,0xe810
		if m.teams[a.side].human then m.selected=a end
		m.corner_request=0
	end
end

-- Ordinary announcement 11 (829a..846a). The two scrolls contain 40
-- original submissions each, with a two-tick initial wait and a 60-tick
-- hold. The actor reads the latch BEFORE the announcement/monitor workers.
local announce<const> = function(m)
	local age<const> = m.tick-m.banner_start
	if age==42 then sound(m,voice[0])
	elseif age==142 then m.corner_announcement=0 end
end

return {award=award, dispatch=dispatch, announce=announce}
