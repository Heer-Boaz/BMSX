local set<const> = require('game/set_piece_actor')
local run_to<const> = require('game/formation').run_to
local geo<const> = require('game/geometry')
local move<const> = require('game/keeper_motion').move
local pass<const> = require('game/kick').pass_to
local rng<const> = require('game/random').advance
local wait<const> = coroutine.yield

-- 1303c..13248, task 01. Use the keeper's live fractional registers.
-- Moving the ball to the spot is not a new match or a keeper-hand service.
local take<const> = function(match,goalkeeper,restart)
	local c<const>,ball<const> = match.tracking,match.ball
	local x<const>,y<const> = restart.x<0 and -0x1900 or 0x1900,restart.y>0xe80 and 0x1200 or 0xa00
	set.claim(match,goalkeeper);c.lock=ball;c.locked=true
	goalkeeper.waiting_out=false;goalkeeper.break_left=0;goalkeeper.break_frame=0;goalkeeper.break_cell=0
	goalkeeper.mode=0;goalkeeper.service=0;goalkeeper.plain=0;goalkeeper.layer2,goalkeeper.layer3,goalkeeper.layer4=0,0,0
	set.approach(match,goalkeeper,x,y,x>0 and 128 or 0,goalkeeper.walk*2)
	c.lock=goalkeeper;c.offset_x=goalkeeper.side==0 and -120 or 120;c.offset_y=0
	ball.x=((x+(x<0 and 448 or -448))<<16)|(ball.x&65535);ball.y=(y<<16)|(ball.y&65535)
	ball.z=ball.z&65535;ball.speed,ball.vz=0,0;ball.parked=false
	ball.flags=ball.flags&0xe41b;set.claim(match,goalkeeper)
	goalkeeper.x,goalkeeper.y=goalkeeper.fx//65536,goalkeeper.fy//65536;goalkeeper.motion=4
	local human<const> = match.teams[goalkeeper.side].count>0
	local command=(match.tick+match.field_clock)&3>1 and 62 or 63
	local remaining=human and 239 or 59
	repeat
		wait()
		if restart.age>=124 then
			if human then command=goalkeeper.command end
			if command&48~=48 then break end
			remaining=remaining-1
		end
	until remaining<0
	local aim<const> = (command&3)-1
	if aim~=2 then
		while run_to(goalkeeper,goalkeeper.side==0 and 0x1850 or -0x1850,y+(aim==0 and 256 or -256),goalkeeper.walk) do wait() end
	end
	local h<const>,distance<const> = geo.polar(ball.x//65536-goalkeeper.fx//65536,ball.y//65536-goalkeeper.fy//65536)
	local vx<const>,vy<const> = geo.vector(h,math.max(0,distance-16))
	local dx<const>,dy<const> = (vx//65536)<<12,(vy//65536)<<12
	local base<const> = 0x1192+9*(((h+16)&255)>>5)
	goalkeeper.motion=0;goalkeeper.layer2=0;goalkeeper.layer3=0
	-- 131ae latches the single composite base before the run-up. The
	-- separate facing word at 131c2 is not the graphic selector. In the
	-- F3 task it also depends on D1 left by the preceding sprite-list
	-- insertion; its open comparison is recorded in uitbal.md.
	for n=0,27 do
		goalkeeper.facing=geo.turn_toward(goalkeeper.facing,h);move(goalkeeper,dx,dy)
		goalkeeper.graphic=base+(n>>2);wait()
		if n==10 then
			local rx<const>,ry<const> = rng(match),rng(match)
			local tx<const> = (0x700+(rx&511))*(goalkeeper.side==0 and 1 or -1)
			local ty<const> = aim==2 and y or ((aim==0 and 0x600 or 0x1400)+(ry&255)-128)
			pass(match,goalkeeper,tx,ty,48);set.whistle(match)
		end
	end
	goalkeeper.set_task=nil;goalkeeper.mode=0;goalkeeper.seen_kick=ball.kicks;goalkeeper.walking=false;goalkeeper.flight=false
end
return {take=take}
