-- 26136 assigns tasks 45 and 46 to eleven players each. The losing
-- eleven are not a second copy of the winners' program.
local motion<const> = require('game/celebration_motion')
local player<const> = require('game/player')
local keeper<const> = require('game/keeper')
local rng<const> = require('game/random').advance
local project<const> = require('video/camera').project
local rom<const> = require('cartlib/rom_dir').resource('ic_ending_cast').addr
local rows<const>: *i16 = rom
local pose<const>: *u8 = rom+204
local sleep<const> = coroutine.yield
local stand<const> = function(a)
	a.film_model=1
	if a.slot==10 then keeper.stand(a,true) else player.stand(a,((a.facing+16)&255)>>5) end
end

-- 26f64/26fc8: negative pose terminates the current strip. The next
-- caller can continue after that separator, holding the preceding pose.
local strip<const> = function(a,pc,base,prop)
	a.film_model=3
	while pose[pc+1]~=255 do
		a.graphic=base+pose[pc+1]
		if prop then
			local pen<const> = pose[prop]
			a.film_prop=pen<128 and 0x1612+pen or 0
			prop=prop+1
		end
		sleep(pose[pc])
		pc=pc+2
	end
	return pc+2
end

-- 2680a/26954: submit the standing composite before turning, including
-- the last partial step. The controller waits for ALL eleven arrivals.
local arrive<const> = function(f,a)
	stand(a)
	repeat sleep();stand(a);motion.turn(a,192) until a.facing==192
	f.waiting=f.waiting-1
end

local lap<const> = function(m,f,a)
	local sign<const> = a.side==0 and 1 or -1
	a.x=(256+192*a.slot)*sign;a.y=0xe80;a.facing=64;stand(a)
	repeat sleep() until f.go
	if a.side~=m.cup.side then -- 26cc0 retires the idle opponent on the first failed projection
		repeat
			sleep()
			local _<const>,x<const>,y<const> = project(m,a.x,a.y,0)
			if ((x+208)&65535)>=416 or ((y+80)&65535)>=336 then break end
		until false
		a.film_model=0;a.film_task=nil;return
	end
	sleep(8*a.slot+2)
	a.film_model=2
	local heading
	for j=0,4 do
		local rand<const> = rng(m)
		local x<const> = rows[88+j*2]+2*(((rand>>8)~128)-128)
		local y<const> = rows[89+j*2]+2*(((rand&255)~128)-128)
		if j==0 then motion.line(m,a,x,y,20,false,false)
		else
			local _<const>,_<const>,_<const>,h<const> = motion.curved(m,a,x,y,0x304,20,false,false);heading=h
		end
	end
	motion.curved(m,a,0x500-256*a.slot,0x1900,heading,20,false,false)
	arrive(f,a)
	repeat sleep() until f.waiting==0
	sleep(112+6*a.slot) -- 26848 DBRA, then 2686a yields before the first pose
	strip(a,162,0x140f+(a.slot==10 and 6 or 0),nil)
	f.posing=f.posing-1;a.film_task=nil
end

-- 26d92 moves the invisible partner's Q16 positions *after* yielding.
-- It does not turn, emit gait frames, or double a step when off screen.
local mark<const> = function(a,x,y,speed)
	local _<const>,n<const>,vx<const>,vy<const> = motion.leg(a,x,y,speed)
	local fx,fy=a.x<<16,a.y<<16
	for j=1,n do
		sleep();fx,fy=fx+vx,fy+vy;a.x,a.y=fx//65536,fy//65536
	end
end

local medals<const> = function(m,f,a)
	local sign<const> = a.side==0 and 1 or -1
	if a.side~=m.cup.side then
		repeat sleep() until f.go
		a.x=0x2000*sign;a.y=0x1380
		sleep(a.slot*16+1)
		for j=0,1 do
			local r<const> = rng(m)
			mark(a,sign*(rows[98+j*2]+(((r&255)~128)-128)),rows[99+j*2]+(((r>>8)~128)-128),27)
		end
		mark(a,0x500-256*a.slot,0x1900,24)
		a.film_ready=true;a.film_task=nil;return
	end
	local r<const> = rng(m)
	a.x=sign*(0x2000+(((r&255)~128)-128));a.y=0x1380+(((r>>8)~128)-128)
	a.facing=a.side==0 and 128 or 0
	repeat sleep() until f.go
	sleep(40+16*a.slot+(rng(m)&31));a.film_model=2
	local other<const> = m.players[(1-a.side)*11+a.slot+1]
	repeat motion.pursue(a,other.x,other.y,0x308,22) until other.film_ready
	motion.curved(m,a,other.x,other.y,0x308,24,false,false)
	arrive(f,a)
	repeat sleep() until a.film_ready
	strip(a,162+0x26f2a-0x26ee2,0x15f6+(a.slot==10 and 6 or 0),162+0x26f52-0x26ee2)
	a.film_task=nil
end

local exchange<const> = function(m,f,a)
	repeat sleep() until f.go
	local n<const> = a.slot*8
	if rows[n+3]~=0 then sleep(rows[n+3]) end
	local win<const> = a.side==m.cup.side
	local sign<const> = m.cup.side==0 and 1 or -1
	a.x=(rows[n]+(win and 8192 or -8192))*sign;a.y=0xe80;a.facing=a.side==0 and 128 or 0
	a.film_model=2
	motion.line(m,a,(rows[n]+(win and 160 or -160))*sign,rows[n+1],rows[n+2],false,false)
	stand(a)
	local at<const> = f.start+rows[n+(win and 4 or 5)]
	if f.age<at then sleep(at-f.age) else sleep() end
	local base<const> = 0x16e9+(a.side==0 and 14 or 0)+(a.slot==10 and 28 or 0)
	local pc=strip(a,win and 0 or 0x50,base,nil)
	if win then f.traded[a.slot]=true end
	sleep(rows[n+(win and 6 or 7)]-1)
	pc=strip(a,pc,base,nil)
	if not win then a.film_shirt=base+13;strip(a,pc,base,nil) end
	a.film_model=0;a.film_task=nil
end

-- 270a8: the presenter walks four world units per vblank. Reaching a
-- player, not a global age, releases the corresponding medal/pose task.
local presenter<const> = function(m,f,a)
	a.x=0x800;a.y=0x1900;a.film_model=3;a.film_prop=0;a.graphic=0x1602
	local dest,slot,pc,left,frame=0x500,0,292,0,0
	local walking=true
	while true do
		left=left-1
		if left<=0 then
			left,frame=pose[pc],pose[pc+1];pc=pc+2
			if frame==255 then
				-- Carry returns to the caller without a wait. The byte
				-- counter is FF; the first step of the new strip reloads.
				left=0;pc=292
				if not walking then
					slot=slot+1
					if slot==11 then dest=dest-0x280 end
					walking=true
				end
				goto next_pose
			end
		end
		a.graphic=0x1602+frame;sleep()
		if walking then
			a.x=a.x-4
			if a.x<=dest then
				if slot==11 then break end
				local man<const> = m.players[m.cup.side*11+slot+1]
				if f.follow_medals then m.tracking.lock=man end
				a.x=dest;dest=dest-256;man.film_ready=true
				pc=162+0x26efe-0x26ee2;walking=false
			end
		end
		::next_pose::
	end
	f.posing=255;a.film_model=0;a.film_task=nil
end
return {lap=lap,medals=medals,exchange=exchange,presenter=presenter,rows=rows}
