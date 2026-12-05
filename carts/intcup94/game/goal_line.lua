local cam<const> = require('video/camera')
local s16<const> = require('game/words').signed16
local rng<const> = require('game/random').advance
local anim<const> = require('game/sideline_animation')
local records<const>: *u16 = require('cartlib/rom_dir').resource('ic_touchline').addr+156
local frames<const>: *u8 = anim.frames

-- 21ca6 slots 35..50. One set of objects serves both ends. 22b14
-- reflects their X and the composite; it does not allocate another row.
local new<const> = function()
	local group<const> = {order={},count=0}
	for i=0,15 do
		local j<const> = i*3
		local v<const> = records[j+2]
		local entry<const> = v&0x8000~=0 and 0x138 or 0xae
		group[i+1]={x=records[j],y=records[j+1],kit=(v>>8)&3,period=v&255,entry=entry,
			stage=entry,delay=0,hold=0,timer=0,cell=0,pc=0,pose=0,shift=0,double=false}
	end
	return group
end

-- 22d5a: which way the attendant looks is a wedge about the ball, not
-- the facing of the current striker. The zero-width centre belongs to 1.
local observe<const> = function(dx,dy)
	local half<const> = math.abs(dx)>>1
	if dy>=half then return 1 elseif dy< -half then return 2 else return 0 end
end

-- 22b98..22d20: only a visible actor executes this tick. Counters survive
-- the draw; leaving the screen selects a fresh entry at 22af6.
local advance<const> = function(m)
	local group<const>,b<const> = m.goal_line,m.ball
	local right<const> = m.scroll_x>=0
	local sign<const> = right and 1 or -1
	-- With this ground lens the farthest Y has the smallest scale.
	-- If even the closest X at that Y is outside, the whole row is out.
	-- The visible list also owns the previous tick's active-state resets.
	local _<const>,edge<const> = cam.project(m,sign*0x1a80,0x1700,0)
	if ((edge+176)&65535)>=352 then
		for j=1,group.count do local a<const> = group[group.order[j]];a.stage=a.entry end
		group.count=0;return
	end
	local bx<const>,by<const> = b.x//65536,b.y//65536
	group.count=0
	for i=1,16 do
		local a<const> = group[i]
		local x<const> = sign*a.x
		local sc<const>,sx<const>,sy<const> = cam.project(m,x,a.y,0)
		local far<const> = sc<=0x20000
		if ((sx+176)&65535)>=352 or ((sy+32)&65535)>=(far and 272 or 320) then a.stage=a.entry
		else
			group.count=group.count+1;group.order[group.count]=i
			a.sx,a.sy,a.scale,a.mirror=sx,sy,far and sc*2 or sc,right
			local z=a.stage
			local dx<const>,dy<const> = bx-x,by-a.y
			if z==0xae or z==0x144 or z==0x138 then
				if z==0x138 then a.delay=(rng(m)&63)+4 end
				a.cell=observe(dx,dy)+(z==0xae and 18 or 0)
				a.hold=a.period;z=z==0xae and 0xc6 or 0x158
			elseif z==0x180 then
				anim.start(a,frames[53]);z=0x18e
			end
			if z==0xc6 or z==0x158 or z==0x18e then
				if b.flags&32~=0 and ((dx+128)&65535)<256 and ((dy+64)&65535)<192 and (b.z>>16)<200 then
					-- 22bcc / 22cb0: reflected ball, one eighth speed lost.
					b.flags=b.flags|4;b.heading=(b.heading+128)&255;b.speed=b.speed-(b.speed>>3)
					if z==0xc6 then anim.start(a,frames[52]);z=0x112
					else anim.start(a,frames[54]);a.shift=sx<0 and -4 or 4;z=0x1f8 end
				elseif z~=0x18e then
					a.hold=a.hold-1
					if a.hold<0 then
						if z==0xc6 then z=0xae
						else a.delay=a.delay-1;z=a.delay<0 and 0x180 or 0x144 end
					end
				end
			end
			if z==0x112 then
				if not anim.playing(a) then z=0x11e end
			elseif z==0x18e then
				if not anim.playing(a) then z=0x138 end
			elseif z==0x1f8 then
				if not anim.playing(a) then z=0x20e end
			end
			a.stage=z;a.pose=0x13dd+a.cell+(far and 25 or 0)
			a.double=z==0x1f8 or z==0x20e
			if a.double then a.offset=s16(sc>>4)*a.shift*4//65536 end
		end
	end
end
return {new=new,advance=advance}
