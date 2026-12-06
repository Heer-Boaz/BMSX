local stands<const> = require('game/stands')
local s16<const> = require('game/words').signed16
local run_to<const> = require('game/formation').run_to
local player<const> = require('game/player')
local wait<const> = coroutine.yield

-- 177b0: nearest TWO available field players by squared distance. Prefer
-- the second within 0x500, keeping slot order on ties; not the ball ranks.
local pick<const> = function(m,side,x,y,except)
	local start<const> = side*11+1
	local first,second=m.players[start],m.players[start]
	local d1,d2=0x7fffffff,0x7fffffff
	for i=start,start+9 do
		local a<const> = m.players[i]
		if a~=except and not a.sent_off and not a.duel and a.action==0 and not a.reaction and not a.sliding and a.aerial==0 and not a.set_task and a.place~=2 then
			local dx<const>,dy<const> = s16(x-a.x),s16(y-a.y)
			local d<const> = (dx*dx+dy*dy)~0x80000000
			if d<d1 then second,d2=first,d1;first,d1=a,d
			elseif d<d2 then second,d2=a,d end
		end
	end
	return d2<=(0x190000~0x80000000) and second or first
end

-- 8578 differs from a contact: do not normalize the low ball flags.
local claim<const> = function(m,a)
	local b<const>,old<const> = m.ball,m.owner
	local changed<const> = b.flags&0x8000~=0 and old~=a
	if changed then old.has_ball=false end
	m.history=((m.history<<1)|(changed and 1 or 0))&65535
	b.flags=(b.flags&0x37fe)|0x8000|(a.side<<14)|a.side
	m.owner=a;a.has_ball=true
end

-- 13738 shares 13640 with formation, then turns in steps of eight and
-- snaps the facing. The later throw target still uses the unsnapped D2/D3.
local approach<const> = function(m,a,x,y,h,speed)
	while run_to(a,x,y,speed) do
		if a.slot~=10 then player.animate(m,a);player.publish(a) end
		wait()
	end
	while true do
		local d<const> = ((h-a.facing+128)&255)-128
		if math.abs(d)<=8 then break end
		a.facing=(a.facing+(d>0 and 8 or -8))&255
		if a.slot==10 then a.x,a.y=a.fx//65536,a.fy//65536;a.motion=4
		else player.stand(a,((a.facing+16)&255)>>5) end
		wait()
	end
	a.facing=h
end

local whistle<const> = function(m)
	local c<const> = m.tracking
	m.ball.flags=m.ball.flags&0xf7ff;c.lock=nil;c.offset_x,c.offset_y=0,0;c.locked=false
	stands.resume();m.stand_zone=-1;m.phase=1;m.score.caption=0;m.set_piece=nil
end
return {pick=pick,claim=claim,approach=approach,whistle=whistle,throw_in=2}
