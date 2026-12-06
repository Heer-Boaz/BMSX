local sound<const> = require('game/sound')
local rom<const> = require('cartlib/rom_dir')
local s16<const> = require('game/words').signed16
local data<const>: *u16 = rom.resource('ic_net').addr

local new<const> = function()
	return {zone=0,active=false,graphic=0,x=0,draw_x=0,mirror=false,recoil=false}
end

-- 7dd6..7eb4: bits track crossing the rear, side and top net planes.
-- The 2c6f2 field effect is also the owner of the impact forces:
-- disabling its graphics must never disable the rebound.
local impact<const> = function(n,b)
	n.active=true;n.recoil=false
	n.speed=b.speed;n.mirror=b.x>=0;n.x=n.mirror and 0x1c80 or -0x1c80
	local speed<const> = s16(b.speed)
	local force<const> = b.flags&0x100~=0 and 3 or (speed<40 and 0 or (speed<64 and 1 or 2))
	n.part=data[math.max(0,math.min(2,(b.y//65536-0xb00)//512))]
	n.pc=data[3+force*3];n.holds=data[4+force*3];n.shifts=data[5+force*3]
	n.left=data[n.holds];b.vz=0
end

local step<const> = function(n,b,first)
	n.graphic=0
	if not n.active then return end
	n.draw_x=n.x
	if not first then
		local dx<const> = s16(data[n.shifts])
		n.x=s16(n.x+(b.x<0 and -dx or dx))
	end
	local pose<const> = s16(data[n.pc])
	if pose>=0 then
		n.graphic=0x1596+(pose==4 and 12 or n.part+pose)
		n.left=n.left-1
		if n.left<=0 then
			n.pc=n.pc+1;n.holds=n.holds+1;n.shifts=n.shifts+1
			n.left=s16(data[n.holds])
		end
	end
	if b.flags&0x100~=0 then
		if s16(data[n.pc])>=0 then return end
	elseif not n.recoil then
		b.vz=b.vz-(32<<16);b.speed=(b.speed-10)&65535
		if s16(b.speed)<=0 then b.heading=(128-b.heading)&255;n.recoil=true;b.speed=(n.speed>>2)+8 end
		return
	else
		if b.z//65536<=0 then b.vz=(16<<16)|(b.vz&65535) end
		if math.abs(b.x//65536)>0x1b00 or s16(data[n.holds])>=0 then return end
	end
	n.active=false;b.flags=b.flags&0xfffd
end

local advance<const> = function(n,b)
	local ax<const>,y<const>,z<const> = math.abs(b.x//65536),b.y//65536,b.z//65536
	local first=false
	if ax<=0x1a00 then n.zone=0
	elseif n.zone&128~=0 then
		local old<const> = n.zone
		local zone=(ax<0x1b00 and 4 or 0)|(y>=0xb00 and y<0x1100 and 2 or 0)|(z<=0x260 and 1 or 0)
		if b.flags&2~=0 then zone=zone|4
		elseif zone&4==0 then
			sound.play(0x26) -- 7e36: rear net impact only
			b.flags=b.flags|2;zone=zone|4;first=true;impact(n,b)
		end
		if zone~=7 and old&7==7 then
			local crossed<const> = old~zone
			zone=zone|(crossed&3)
			if crossed&2~=0 then
				b.y=((y<=0xe80 and 0xb00 or 0x1100)<<16)|(b.y&65535)
				b.speed=b.speed>>1;b.heading=(-b.heading)&255
			end
			if crossed&1~=0 then
				b.z=(0x260<<16)|(b.z&65535);b.vz=(-b.vz)//2;b.speed=b.speed>>1
			end
		end
		n.zone=128|zone
	end
	step(n,b,first)
end
return {new=new,advance=advance,impact=impact,step=step}
