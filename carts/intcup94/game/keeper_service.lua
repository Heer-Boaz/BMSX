local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local geo<const> = require('game/geometry')
local motion<const> = require('game/keeper_motion')
local rng<const> = require('game/random').advance
local kick<const> = require('game/kick')
local pose<const> = require('game/keeper_pose')
local layers<const>: *u8 = pose.orders
local directions<const>: *u8 = pose.orders+114

-- 1217e, 123b2, 124de: this task survives the suspension of the regular
-- ball task. A held composite is NOT a second ball following the keeper.
local pickup<const>,high<const>,low<const>,turn<const>,wait<const>,juggle<const>,punt<const>,throw<const>,retreat<const> = 1,2,3,4,5,6,7,8,9

local slide<const> = function(a,b)
	a.vx,a.vy=geo.vector(b.heading,b.speed)
	motion.move(a,a.vx,a.vy)
	if not motion.inside(a) then b.speed=0;motion.clamp(a) end
	local decay<const> = b.speed>>3
	b.speed=decay~=0 and b.speed-decay or 0
end

-- 12854 and 128dc: A drops then kicks, B throws. The CPU chooses
-- straight or diagonal with one word. Straight up/down is biased away
-- from the goal by exactly one octant for the human goalie's team.
local issue<const> = function(m,a,by_hand)
	local h
	if a==m.selected then
		h=directions[m.nibble]
		if h==255 then h=a.side==0 and 128 or 0
		elseif h==64 or h==192 then h=h+((h==64)==(a.side==0) and 32 or -32) end
	else
		local r<const> = rng(m)&3
		local bias<const> = r==0 and 32 or (r==3 and -32 or 0)
		h=a.side==0 and (128+bias) or (-bias)&255
	end
	local b<const> = m.ball
	b.parked=true;a.facing=h;a.service_tick=0;a.gait=a.timeout&65535
	if by_hand then a.service=throw
	else
		a.service=punt;b.flags=(b.flags|0x400)&0xff5f
		a.vx,a.vy=geo.vector(h,a.walk)
	end
end

local deliver<const> = function(m,a,reach,speed)
	local dx<const>,dy<const> = geo.vector(a.facing,reach)
	kick.pass_to(m,a,a.x+dx//65536,math.max(0x400,math.min(0x1600,a.y+dy//65536)),speed)
end

local advance<const> = function(m,a)
	local b<const> = m.ball
	local n=a.service_tick
	if a.service==pickup then
		sound.play(0x1f) -- 1217e
		-- 12198 tests height at receipt, not the predicted landing.
		b.parked=true;a.service_tick=0;n=0;a.mode=0
		b.speed=b.speed//2
		if ((b.z//65536-a.z)&65535)>128 or b.flags&0x300~=0 then
			b.flags=b.flags&0xfcff
			stands.start(0x3e) -- 121fa
			a.service=high;a.flash=15;a.slide_done=false
			a.base=0xfad+6*(((a.facing+16)&255)>>5)
		else a.service=low;a.base=0x1085+15*(((a.facing+16)&255)>>5) end
	end
	if a.service==high then
		if not a.slide_done then
			slide(a,b)
			if b.speed<=8 then a.slide_done=true;a.service_tick=0 end
		elseif n>=31 then
			b.heading=a.facing;a.service=turn;n=0
		end
		if a.service==high then
			a.graphic=a.base;a.plain=6
			a.layer2=(((a.facing-48)&255)<32) and 0 or a.base+1
			a.service_tick=a.service_tick+1
			return true
		end
	elseif a.service==low then
		if n<46 then
			if n<12 then slide(a,b) end
			if n<4 then a.graphic=a.base
			else
				local stage<const> = n<12 and 1+((n-4)>>2) or (n<30 and 3 or 4+((n-30)>>2))
				pose.pair(a,a.base+stage,a.base+stage+7,layers[(((a.facing+16)&255)>>5)*7+stage-1])
			end
			a.service_tick=n+1;return true
		end
		a.service=turn;n=0
	end
	if a.service==turn then
		if n==0 then stands.interruption() end -- 123be
		local h<const> = a.side==0 and 128 or 0
		if n<30 then
			local d<const> = ((h-a.facing+128)&255)-128
			-- 12422 writes the low byte, 12434 adds to the word:
			-- the French keeper can publish 0100 until 124de clears it.
			if d>=-7 and d<=7 then a.facing=(a.facing&0xff00)|h
			else a.facing=(a.facing+(d>0 and 8 or -8))&65535 end
			local oct<const> = (a.facing>>5)&7
			a.graphic=0xf05+oct;a.plain=1;a.layer2=0xe7d+oct
			a.layer3=(oct>=4 and 0xe6d or 0xefd)+oct
			a.layer4=(oct>=4 and 0xefd or 0xe6d)+oct
			a.service_tick=n+1;return true
		end
		a.facing=h;m.tracking.offset_x=a.side==0 and -104 or 104
		a.timeout=239
		if a~=m.selected then a.timeout=a.timeout-60-(rng(m)&63) end
		if (m.tick+m.field_clock)&1~=0 then a.service=juggle;b.heading=h
		else a.service=wait end
		a.idle_frame=0;a.idle_left=30;n=0
	end

	-- 12642 is called per original wait iteration. On catching the idle
	-- bounce, control reaches the next wait and polls again on that tick.
	while a.service==juggle or a.service==wait do
		local timeout<const> = a.timeout-1;a.timeout=timeout
		local command<const> = a==m.selected and a.last_command or 63
		if timeout<0 then issue(m,a,a~=m.selected and ((m.tick+m.field_clock)&1)~=0);n=0;break
		elseif command&16==0 then issue(m,a,false);n=0;break
		elseif command&32==0 then issue(m,a,true);n=0;break end
		if a.service==wait then
			local base<const> = a.side==0 and 0x1127 or 0x111d
			if a.idle_left==0 then
				a.idle_frame=(a.idle_frame&3)+1
				local r<const> = rng(m)&7
				a.idle_left=5+(r==0 and 14 or r)
			end
			pose.pair(a,base+a.idle_frame,base+a.idle_frame+5,1)
			a.idle_left=a.idle_left-1;return true
		end
		local base<const> = a.side==0 and 0x1138 or 0x1131
		if n<24 then
			local g<const> = base+(n>>3);pose.pair(a,g,g+4,1)
		elseif n==24 then
			-- 1257c positions the integer halves before the ball wakes.
			b.x=((a.x+(a.side==0 and -120 or 120))<<16)|(b.x&65535)
			b.y=(a.y<<16)|(b.y&65535);b.z=(256<<16)|(b.z&65535)
			b.speed=0;b.vz=-0x100000;b.parked=false;a.graphic=base+2
		elseif n==25 then
			if b.vz>0 and b.z//65536>=192 then b.parked=true;n=26;goto poll end
			if b.z//65536==0 then b.vz=0x200000 end
			a.graphic=base+(b.z//65536<160 and 3 or 2)
			a.service_tick=n;return true
		else
			local g<const> = base+(n<30 and 2 or 1);pose.pair(a,g,g+4,1)
			if n==33 then n=7 end
		end
		a.service_tick=n+1;return true
		::poll::
	end
	if a.service==throw then
		local oct<const> = a.facing>>5
		local base<const> = 0x113f+oct*8
		if n<20 then
			local i<const> = n<8 and 0 or (n<14 and 1 or 2)
			local order=layers[90+oct*3+i]
			if i~=0 and order==0 then order=1 end
			pose.pair(a,base+i,base+i+5,order)
		else
			if n==20 then
				b.x=(a.x<<16)|(b.x&65535);b.y=(a.y<<16)|(b.y&65535)
				b.z=((a.z+384)<<16)|(b.z&65535);b.parked=false
				deliver(m,a,0xe00,36);b.flags=(b.flags|0x400)&0xff5f
			end
			a.graphic=base+(n<29 and 3 or 4)
		end
		if n<38 then a.service_tick=n+1;return true end
	elseif a.service==punt then
		local base<const> = 0x1191+(a.facing>>5)*9
		if n<4 then pose.pair(a,base,base+8,1)
		elseif n<60 then
			if n==4 then
				local dx<const>,dy<const> = geo.vector(a.facing,128)
				b.x=((a.x+dx//131072)<<16)|(b.x&65535);b.y=((a.y+dy//131072)<<16)|(b.y&65535)
				b.z=(320<<16)|(b.z&65535);b.parked=false
				kick.launch(m,a,a.facing,a.walk+6,0)
			elseif n==28 then
				b.flags=b.flags&0xf7ff
				if b.heading==a.facing then deliver(m,a,0x1200,40) end
			end
			motion.move(a,a.vx,a.vy)
			a.graphic=base+1+((n-4)>>3)
		end
		if n<60 then a.service_tick=n+1;return true end
		a.service=retreat
	end
	if a.service==retreat and not motion.inside(a) then
		local h<const> = geo.polar((a.side==0 and 0x1700 or -0x1700)-a.x,0xd80-a.y)
		a.facing=geo.turn_toward(a.facing,h)
		a.vx,a.vy=geo.vector(h,a.walk);motion.move(a,a.vx,a.vy);a.gait=(a.gait+8)&65535;a.motion=1
		return true
	end
	-- 12a34/17a6c release the match before normal actor dispatch resumes.
	a.service=0;a.seen_kick=b.kicks;a.walking=false;a.flight=false
	stands.resume();m.stand_zone=-1;m.tracking.offset_x=0;m.phase=1
	return false
end

return {advance=advance,pickup=pickup,turn=turn,high=high}
