local set<const> = require('game/set_piece_actor')
local run_to<const> = require('game/formation').run_to
local geo<const> = require('game/geometry')
local move<const> = require('game/keeper_motion').move
local pass<const> = require('game/kick').pass_to
local rng<const> = require('game/random').advance
local wait<const> = coroutine.yield

-- 1303c..13248, task 01. Use the keeper's live fractional registers.
-- Moving the ball to the spot is not a new match or a keeper-hand service.
local take<const> = function(m,a,g)
	local c<const>,b<const> = m.tracking,m.ball
	local x<const>,y<const> = g.x<0 and -0x1900 or 0x1900,g.y>0xe80 and 0x1200 or 0xa00
	set.claim(m,a);c.lock=b;c.locked=true
	a.waiting_out=false;a.break_left=0;a.break_frame=0;a.break_cell=0
	a.mode=0;a.service=0;a.plain=0;a.layer2,a.layer3,a.layer4=0,0,0
	set.approach(m,a,x,y,x>0 and 128 or 0,a.walk*2)
	c.lock=a;c.offset_x=a.side==0 and -120 or 120;c.offset_y=0
	b.x=((x+(x<0 and 448 or -448))<<16)|(b.x&65535);b.y=(y<<16)|(b.y&65535)
	b.z=b.z&65535;b.speed,b.vz=0,0;b.parked=false
	b.flags=b.flags&0xe41b;set.claim(m,a)
	a.x,a.y=a.fx//65536,a.fy//65536;a.motion=4
	local human<const> = m.teams[a.side].count>0
	local command=(m.tick+m.field_clock)&3>1 and 62 or 63
	local remaining=human and 239 or 59
	repeat
		wait()
		if g.age>=124 then
			if human then command=a.command end
			if command&48~=48 then break end
			remaining=remaining-1
		end
	until remaining<0
	local aim<const> = (command&3)-1
	if aim~=2 then
		while run_to(a,a.side==0 and 0x1850 or -0x1850,y+(aim==0 and 256 or -256),a.walk) do wait() end
	end
	local h<const>,distance<const> = geo.polar(b.x//65536-a.fx//65536,b.y//65536-a.fy//65536)
	local vx<const>,vy<const> = geo.vector(h,math.max(0,distance-16))
	local dx<const>,dy<const> = (vx//65536)<<12,(vy//65536)<<12
	local base<const> = 0x1192+9*(((h+16)&255)>>5)
	a.motion=0;a.layer2=0;a.layer3=0
	-- 131ae latches the single composite base before the run-up. The
	-- separate facing word at 131c2 is not the graphic selector. In the
	-- F3 task it also depends on D1 left by the preceding sprite-list
	-- insertion; its open comparison is recorded in uitbal.md.
	for n=0,27 do
		a.facing=geo.turn_toward(a.facing,h);move(a,dx,dy)
		a.graphic=base+(n>>2);wait()
		if n==10 then
			local rx<const>,ry<const> = rng(m),rng(m)
			local tx<const> = (0x700+(rx&511))*(a.side==0 and 1 or -1)
			local ty<const> = aim==2 and y or ((aim==0 and 0x600 or 0x1400)+(ry&255)-128)
			pass(m,a,tx,ty,48);set.whistle(m)
		end
	end
	a.set_task=nil;a.mode=0;a.seen_kick=b.kicks;a.walking=false;a.flight=false
end
return {take=take}
