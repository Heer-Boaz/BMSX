-- 26136 assigns tasks 45 and 46 to eleven players each. The losing
-- eleven are not a second copy of the winners' program.
local geo<const> = require('game/geometry')
local motion<const> = require('game/celebration_motion')
local rng<const> = require('game/random').advance
local project<const> = require('video/camera').project
local rom<const> = require('bmsx/assets').bin_ic_ending_cast_addr
local rows<const>: *i16 = rom
local pose<const>: *u8 = rom+204
local sleep<const> = coroutine.yield
local stand<const> = function(performer)
	performer.film_model=1
	if performer.is_goalkeeper then performer:stand(true) else performer:stand(((performer.facing+16)&255)>>5) end
end

-- 26f64/26fc8: negative pose terminates the current strip. The next
-- caller can continue after that separator, holding the preceding pose.
local strip<const> = function(performer,pc,base,prop)
	performer.film_model=3
	while pose[pc+1]~=255 do
		performer.graphic=base+pose[pc+1]
		if prop then
			local pen<const> = pose[prop]
			performer.film_prop=pen<128 and 0x1612+pen or 0
			prop=prop+1
		end
		sleep(pose[pc])
		pc=pc+2
	end
	return pc+2
end

-- 2680a/26954: submit the standing composite before turning, including
-- the last partial step. The controller waits for ALL eleven arrivals.
local arrive<const> = function(f,performer)
	stand(performer)
	repeat sleep();stand(performer);motion.turn(performer,192) until performer.facing==192
	f.waiting=f.waiting-1
end

local lap<const> = function(match,f,performer)
	local sign<const> = performer.side==0 and 1 or -1
	performer.x=(256+192*performer.slot)*sign;performer.y=0xe80;performer.facing=64;stand(performer)
	repeat sleep() until f.go
	if performer.side~=match.cup.side then -- 26cc0 retires the idle opponent on the first failed projection
		repeat
			sleep()
			local _<const>,x<const>,y<const> = project(match,performer.x,performer.y,0)
			if ((x+208)&65535)>=416 or ((y+80)&65535)>=336 then break end
		until false
		performer.film_model=0;performer.film_task=nil;return
	end
	sleep(8*performer.slot+2)
	performer.film_model=2
	local heading
	for j=0,4 do
		local rand<const> = rng(match)
		local x<const> = rows[88+j*2]+2*(((rand>>8)~128)-128)
		local y<const> = rows[89+j*2]+2*(((rand&255)~128)-128)
		motion.travel(performer,x,y,20,j~=0 and 0x304)
		while motion.advance(performer,match) do sleep() end
		if j~=0 then heading=performer.route.heading end
	end
	motion.travel(performer,0x500-256*performer.slot,0x1900,20,heading)
	while motion.advance(performer,match) do sleep() end
	arrive(f,performer)
	repeat sleep() until f.waiting==0
	sleep(112+6*performer.slot) -- 26848 DBRA, then 2686a yields before the first pose
	strip(performer,162,0x140f+(performer.is_goalkeeper and 6 or 0),nil)
	f.posing=f.posing-1;performer.film_task=nil
end

-- 26d92 moves the invisible partner's Q16 positions *after* yielding.
-- It does not turn, emit gait frames, or double a step when off screen.
local mark<const> = function(performer,x,y,speed)
	local _<const>,n<const>,vx<const>,vy<const> = motion.leg(performer,x,y,speed)
	local fx,fy=performer.x<<16,performer.y<<16
	for j=1,n do
		sleep();fx,fy=fx+vx,fy+vy;performer.x,performer.y=fx//65536,fy//65536
	end
end

local medals<const> = function(match,f,performer)
	local sign<const> = performer.side==0 and 1 or -1
	if performer.side~=match.cup.side then
		repeat sleep() until f.go
		performer.x=0x2000*sign;performer.y=0x1380
		sleep(performer.slot*16+1)
		for j=0,1 do
			local r<const> = rng(match)
			mark(performer,sign*(rows[98+j*2]+(((r&255)~128)-128)),rows[99+j*2]+(((r>>8)~128)-128),27)
		end
		mark(performer,0x500-256*performer.slot,0x1900,24)
		performer.film_ready=true;performer.film_task=nil;return
	end
	local r<const> = rng(match)
	performer.x=sign*(0x2000+(((r&255)~128)-128));performer.y=0x1380+(((r>>8)~128)-128)
	performer.facing=performer.side==0 and 128 or 0
	repeat sleep() until f.go
	sleep(40+16*performer.slot+(rng(match)&31));performer.film_model=2
	local other<const> = match.players[(1-performer.side)*11+performer.slot+1]
	repeat
		motion.chase(performer,geo.polar(other.x-performer.x,other.y-performer.y),0x308,22,false)
		while motion.advance(performer,match) do sleep() end
	until other.film_ready
	motion.travel(performer,other.x,other.y,24,0x308)
	while motion.advance(performer,match) do sleep() end
	arrive(f,performer)
	repeat sleep() until performer.film_ready
	strip(performer,162+0x26f2a-0x26ee2,0x15f6+(performer.is_goalkeeper and 6 or 0),162+0x26f52-0x26ee2)
	performer.film_task=nil
end

local exchange<const> = function(match,f,performer)
	repeat sleep() until f.go
	local n<const> = performer.slot*8
	if rows[n+3]~=0 then sleep(rows[n+3]) end
	local win<const> = performer.side==match.cup.side
	local sign<const> = match.cup.side==0 and 1 or -1
	performer.x=(rows[n]+(win and 8192 or -8192))*sign;performer.y=0xe80;performer.facing=performer.side==0 and 128 or 0
	performer.film_model=2
	motion.travel(performer,(rows[n]+(win and 160 or -160))*sign,rows[n+1],rows[n+2])
	while motion.advance(performer,match) do sleep() end
	stand(performer)
	local at<const> = f.start+rows[n+(win and 4 or 5)]
	if f.age<at then sleep(at-f.age) else sleep() end
	local base<const> = 0x16e9+(performer.side==0 and 14 or 0)+(performer.is_goalkeeper and 28 or 0)
	local pc=strip(performer,win and 0 or 0x50,base,nil)
	if win then f.traded[performer.slot]=true end
	sleep(rows[n+(win and 6 or 7)]-1)
	pc=strip(performer,pc,base,nil)
	if not win then performer.film_shirt=base+13;strip(performer,pc,base,nil) end
	performer.film_model=0;performer.film_task=nil
end

-- 270a8: the presenter walks four world units per vblank. Reaching a
-- player, not a global age, releases the corresponding medal/pose task.
local presenter<const> = function(match,f,performer)
	performer.x=0x800;performer.y=0x1900;performer.film_model=3;performer.film_prop=0;performer.graphic=0x1602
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
		performer.graphic=0x1602+frame;sleep()
		if walking then
			performer.x=performer.x-4
			if performer.x<=dest then
				if slot==11 then break end
				local man<const> = match.players[match.cup.side*11+slot+1]
				if f.follow_medals then match.tracking.lock=man end
				performer.x=dest;dest=dest-256;man.film_ready=true
				pc=162+0x26efe-0x26ee2;walking=false
			end
		end
		::next_pose::
	end
	f.posing=255;performer.film_model=0;performer.film_task=nil
end
return {lap=lap,medals=medals,exchange=exchange,presenter=presenter,rows=rows}
