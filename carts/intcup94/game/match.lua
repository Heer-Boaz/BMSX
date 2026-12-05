local player<const> = require('game/player')
local ball<const> = require('game/ball')
local kick<const> = require('game/kick')
local camera<const> = require('video/camera')

local new<const> = function()
	local m<const> = {tick=0,players={},ball=ball.new(),owner=nil,selected=nil,phase=0,
		scroll_x=0,scroll_y=160,tracking=camera.new()}
	for side=0,1 do for i=0,10 do
		m.players[side*11+i+1]=player.new(side,i)
	end end
	m.selected=m.players[1];m.selected.kit=0x1c
	return m
end

-- 81ea: unsigned word boxes, in slot order. First the opposition if the
-- ball is held; for a loose ball, team one then team two as at 7aee.
local contact<const> = function(m,first,count)
	local b<const> = m.ball
	local hx,hy=0x68,0x58
	if b.flags&0x8000~=0 then hx,hy=40,32
	elseif b.speed>40 then hx,hy=64,48 end
	local x<const>,y<const>,z<const> = b.x//65536,b.y//65536,b.z//65536
	for index=first,first+count-1 do
		local a<const> = m.players[index]
		if a.slot~=10 and a.action==0 and ((z-a.z)&65535)<0x1c0
			and ((x-a.x+hx)&65535)<hx*2+1 and ((y-a.y+hy)&65535)<hy*2+1
			and (a~=m.owner or b.flags&0x1000==0) then
			return a
		end
	end
end

local possession<const> = function(m)
	local b<const> = m.ball
	local a
	if b.flags&0x8000==0 then a=contact(m,1,22)
	elseif m.owner.side==0 then a=contact(m,12,11)
	else a=contact(m,1,11) end
	if a then
		local held<const> = (b.flags&0x8000)~=0
		if m.owner then m.owner.has_ball=false end
		m.owner=a;a.has_ball=true
		b.flags=(b.flags&0x27fe)|0x8000|(a.side<<14)|a.side
		if not held then b.heading,b.vz=a.facing,0 end
		b.radius,b.inner=0xe0,0x58
		if a.side==0 then m.selected.kit=0;m.selected=a;a.kit=0x1c end
	end
	if b.flags&0x8800==0x8000 then ball.foot(b,m.owner) end
end

local advance<const> = function(m,keys)
	if m.phase>=2 then return end
	local b<const> = m.ball
	local nibble<const> = (~keys)&15
	-- 3be6..3c34 / 23d72: two opening presentation waits. On this
	-- US-FRA route control and the normal camera task start together,
	-- 242 game ticks after the original field-player entry.
	if m.tick==242 then m.phase=1 end
	if m.phase==1 then camera.follow(m) end
	for i=1,22 do
		local a<const> = m.players[i]
		if a.action~=0 then kick.advance_pose(a) end
		if m.phase==0 then
			player.approach(a,b)
		elseif a.action==0 and a==m.selected then
			local x<const>,y<const>,moving<const> = player.move(a,nibble)
			a.moving=moving
			if a.has_ball and keys&16~=0 and nibble~=15 then kick.shoot(a,b,m.tick)
			elseif a.has_ball and keys&32~=0 then kick.pass(a,b,nibble,x,y)
			else a.x,a.y=x,y end
		else a.moving=false end
		player.animate(a)
	end
	possession(m)
	ball.advance(b,m.tick)
	-- 7d12..7dcc, the ball centre enters a 0x100-deep end plane.
	local x<const>,y<const>,z<const> = math.abs(b.x//65536),b.y//65536,b.z//65536
	if x>0x1a00 and x<0x1b00 and y>=0xb00 and y<0x1100 and z<=0x260 then
		if y<0xb20 or y>0x10e0 or z>0x240 then
			-- 7d80 / 85f4: the post/crossbar reflects horizontal flight.
			b.flags=b.flags&0xfcff
			b.x=((b.x<0 and -0x19ff or 0x19ff)<<16)|(b.x&65535)
			b.heading=(128-b.heading)&255
		else b.flags=(b.flags|0x80)&0xfffd;m.phase=2 end
	elseif ((y-0x100)&65535)>0x1800 then b.flags=b.flags|0x40;m.phase=3
	elseif x>0x1a00 then b.flags=b.flags|0x20;m.phase=3 end
	m.tick=m.tick+1
end
return {new=new,advance=advance}
