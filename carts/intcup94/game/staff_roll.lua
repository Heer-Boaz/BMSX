local apu<const> = require('cartlib/apu')
local music<const> = require('game/music')
local sound<const> = require('game/sound')
local script<const>: *u16 = require('cartlib/rom_dir').resource('ic_staff').addr
local lens<const> = require('video/camera').latch
local optics<const>: *u16 = require('cartlib/rom_dir').resource('ic_ending_lens').addr
local divs<const> = require('game/words').divs
local random<const> = require('game/random').advance
-- 25c90 chooses the ending once. The staff and music are independent
-- arcade tasks; neither the script's last row nor key-up ends the credit.
local begin<const> = function(m,f)
	f.ending=1+random(m)%3;f.rows={};f.pc=0;f.wait=0;f.op=-1
	f.center_x=160;f.center_y=112
	local base<const> = 10*(f.ending-1)
	local c<const> = m.tracking
	c.angle,c.height,c.focal=optics[base+1],optics[base+2],optics[base+3];lens(c)
	m.scroll_x=f.ending==2 and 416 or 0;m.scroll_y=0xe80//16-16
end

local advance<const> = function(m,f,pressed)
	-- 261f2 / 264a2: these two camera programs have a fixed
	-- first move (the second film waits on the parade actor at 2631a).
	if f.ending~=2 then
		local t<const> = f.age-(f.ending==1 and 222 or 402)
		local base<const> = (f.ending-1)*10
		local n<const> = optics[base+5]
		if t>=1 and t<=n then
			local c<const> = m.tracking
			c.angle=optics[base+1]+(divs((optics[base+6]-optics[base+1])<<16,n)*t)//65536
			c.focal=optics[base+3]+(divs((optics[base+8]-optics[base+3])<<16,n)*t)//65536
			lens(c)
		end
	end
	-- The zoom-out call returns through 2a5a, clearing that PF only.
	if f.op==3 and f.wait==1 then
		for i=0,13 do f.rows[i]=nil end
		f.digits=nil;f.publisher=false
	end
	-- 25dc4 / 25e8e / 25f74 set up the pitch before the 200-vblank
	-- hold. 27220, 27494 and 27c46 then run concurrently.
	local tick<const> = f.age-222
	if tick<0 then return false end
	-- 27494 is a separate task: an action skips the film, it does not
	-- send 9E. 25db2 stops the score when the film actually retires.
	if tick==0 then
		sound.use_slots(music.ending.voices,15);music.band.start(music.ending,apu.sample_sequence())
	elseif tick==0x1374 then music.band.fade(apu.sample_sequence()) end
	if not f.out and tick>0 and (pressed&48~=0 or tick==0x1374+0x21c+2) then f.out=f.age end
	if f.out and f.age==f.out+65 then music.band.stop();return true end
	if tick<2 or f.pc<0 then return false end
	if f.wait>0 then
		f.wait=f.wait-1
		if f.wait~=0 then return false end
	end
	while true do
		local pc<const> = f.pc
		local op<const>,a<const>,b<const> = script[pc],script[pc+1],script[pc+2]
		f.pc=pc+3;f.op=op
		if op==0 then f.rows[a]=b
		elseif op==12 then f.digits=b
		elseif op==1 then f.wait=a
		elseif op==2 or op==3 or op==9 then
			f.center_x=a;f.center_y=224-b
			f.wait=op==2 and 33 or (op==3 and 32 or 1)
		elseif op==4 then f.center_x=160;f.center_y=224-a;f.wait=32
		elseif op==5 then f.wait=1
		elseif op==6 then f.wait=43
		elseif op==7 then f.wait=64
		elseif op==8 then
			for i=a-b+1,a do f.rows[i]=nil end
		elseif op==10 then f.publisher=true
		else f.pc=-1;return false end
		if f.wait~=0 then return false end
	end
end
return {begin=begin,advance=advance}
