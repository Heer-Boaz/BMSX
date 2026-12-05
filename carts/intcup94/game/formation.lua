local geo<const> = require('game/geometry')
local rng<const> = require('game/random').advance
local s16<const> = require('game/words').signed16
local lanes<const>: *u8 = geo.lanes
local columns<const>: *u16 = geo.lane_x

-- 2f1d2/2f2e6: open play can keep a previously issued target; 1780a
-- always issues a fresh one. Both consume a word even on an unchanged lane.
local choose<const> = function(m,a,bx,by,keep)
	local r<const> = rng(m)
	local col=math.min(11,math.max(0,(bx+0x1800)//1024))
	if a.side~=0 then col=11-col end
	local lane<const> = lanes[(a.side*10+a.role)*12+col]&127
	if keep and a.lane==lane then return end
	local x=s16(columns[lane&15]);if a.side~=0 then x=-x end
	if keep then
		a.lane=lane
		if a.defending then x=x+(a.side==0 and 512 or -512) end
	else
		local offset<const> = a.side==m.owner.side and 0x600 or 0xb00
		x=x+(m.owner.side==0 and -offset or offset)
	end
	a.aim_x=x+(((r&255)~128)-128)*2
	a.aim_y=((lane&0x70)<<6)+(((r>>8)~128)-128)*2+0x300+(by>=0xd00 and 0x400 or 0)
end

local player<const> = require('game/player')
-- 173ac/1780a -> 13640. The positional task carries the fractional
-- registers for this run, not the normal outfielder's word-at-a-time gait.
local regroup<const> = function(m,a)
	if a.place==1 then
		choose(m,a,m.stop_x,m.stop_y,false)
		a.place=2;a.place_fx=(a.x<<16)|(a.x<0 and 65535 or 0);a.place_fy=(a.y<<16)|(a.y<0 and 65535 or 0)
		a.task=0;a.remaining=0;a.play=0;a.pursuing=false;a.boost=0
	end
	if a.place==2 then
		local dx<const>,dy<const> = a.aim_x-a.x,a.aim_y-a.y
		local speed<const> = a.walk+(a.walk>>1)
		if math.abs(dx)>speed or math.abs(dy)>speed then
			local h<const> = geo.polar(dx,dy)
			a.facing=geo.turn_toward(a.facing,h)
			local vx<const>,vy<const> = geo.vector(h,speed)
			a.place_fx,a.place_fy=a.place_fx+vx,a.place_fy+vy
			a.x,a.y=a.place_fx//65536,a.place_fy//65536;a.moving=true
			return
		end
		a.x,a.y=a.aim_x,a.aim_y;a.gait=1;a.place=3
	end
	a.target=geo.polar(m.ball.x//65536-a.x,m.ball.y//65536-a.y)
	player.turn(a,a.target);player.ready(a)
end
return {choose=choose,regroup=regroup}
