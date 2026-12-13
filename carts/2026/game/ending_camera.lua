-- Camera task 7. A key (26608) interpolates four signed registers;
-- 265ba can interpolate the camera subject in the very same loop.
local keys<const>: *i16 = require('cartlib/rom_dir').resource('ic_ending_lens').addr
local cast<const>: *i16 = require('game/ending_cast').rows
local divs<const> = require('game/words').divs
local sleep<const> = coroutine.yield
local travel<const> = function(c,p,k,x,y)
	local n<const> = keys[k]
	local a,h,l,b=c.angle<<16,c.height<<16,c.focal<<16,c.offset_y<<16
	local da<const>,dh<const> = divs((keys[k+1]-c.angle)<<16,n),divs((keys[k+2]-c.height)<<16,n)
	local dl<const>,db<const> = divs((keys[k+3]-c.focal)<<16,n),divs((keys[k+4]-c.offset_y)<<16,n)
	local px,py,dx,dy=0,0,0,0
	if x then
		c.lock=p;c.locked=true
		px,py=p.x&~65535,p.y&~65535;dx,dy=divs((x<<16)-px,n),divs((y<<16)-py,n)
	end
	for i=1,n do
		a,h,l,b=a+da,h+dh,l+dl,b+db
		c.angle,c.height,c.focal,c.offset_y=a//65536,h//65536,l//65536,b//65536
		if x then px,py=px+dx,py+dy;p.x,p.y=px,py end
		sleep()
	end
end

local run<const> = function(match,f)
	local c<const>,p<const> = match.tracking,match.ball
	local side<const> = match.cup.side
	local first<const> = 1+11*side
	local sign<const> = side==0 and 1 or -1
	if f.ending==1 then -- 261c0
		travel(c,p,0)
		-- 6c12 then installs stage 2's ordinary lens.
		c.angle,c.height,c.focal=128,120,344
		repeat sleep() until f.go
		c.lock=match.players[first];c.locked=true;c.pan_limit=32
		travel(c,p,5)
		for i=1,10 do c.lock=match.players[first+i];sleep(120) end
		travel(c,p,10)
		c.lock=match.players[first+5]
		repeat sleep() until f.waiting==0
		c.locked=true;travel(c,p,15)
		repeat sleep() until f.posing==0
		sleep(65);f.fade_request=true
		local x<const>,y<const> = c.lock.x,c.lock.y
		p.x,p.y=x<<16,y<<16;travel(c,p,20,x,-256)
	elseif f.ending==2 then -- 262d0: track player six, then player three
		local sixth<const>,third<const> = match.players[first+5],match.players[first+2]
		c.lock=sixth;c.locked=true;travel(c,p,25)
		sleep(3)
		while not f.go or ((sixth.x+0x1800)&65535)>=0x3000 do sleep(4) end
		travel(c,p,30);sleep(60);travel(c,p,35)
		repeat sleep() until third.film_ready
		p.x,p.y=sixth.x<<16,sixth.y<<16
		travel(c,p,40,third.x,third.y);c.pan_limit=16;f.follow_medals=true
		repeat sleep() until sixth.film_ready
		f.follow_medals=false;sleep(180)
		local x<const>,y<const> = sixth.x,sixth.y
		p.x,p.y=x<<16,y<<16;travel(c,p,45,x,0);sleep(200)
		f.posing=255;p.x,p.y=x<<16,-2048<<16;travel(c,p,50,x,y)
	else -- 26446: paired shirt exchange with a moving camera target
		c.lock=p;c.locked=true;travel(c,p,55)
		repeat sleep() until f.go
		sleep(180)
		p.x,p.y=(cast[0]*sign)<<16,cast[1]<<16;c.pan_limit=8;travel(c,p,60)
		sleep(600);c.pan_limit=32;travel(c,p,65,cast[8]*sign,cast[9]);travel(c,p,70)
		sleep(403);c.locked=false;p.x,p.y=(cast[24]*sign)<<16,cast[25]<<16;travel(c,p,75)
		sleep(300);travel(c,p,80,p.x//65536,cast[81]);p.x=(cast[80]*sign)<<16
		sleep(500);travel(c,p,85)
		f.fade_request=true;travel(c,p,90,p.x//65536,8192)
	end
	f.camera_task=nil
end
return {run=run}
