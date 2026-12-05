local geometry<const> = require('game/geometry')
local s16<const> = require('game/words').signed16

-- Word deltas and quarter-speed diagonals at bcf4. Indexed by the F3's
-- active-low UDLR nibble; incompatible opposite pairs dispatch to bd64.
rodata directions: u16[] = {65535,65535,65535,65535,65535,160,96,128,65535,224,32,0,65535,192,64,65534}
local turn<const> = function(a,heading)
	local target<const> = heading & 0xf8
	local old<const> = a.facing
	if target==old then return end
	local d<const> = (target-old)&65535
	if (target<old and s16(d) < -128) or (target>=old and d<128) then a.facing=(old+8)&0xf8
	else a.facing=(old-8)&0xf8 end
end

-- bcf4 operates on D2/D3. The caller either stores that position or
-- dispatches a kick using the still-uncommitted words.
local move<const> = function(a,nibble)
	local h<const> = s16(directions[nibble])
	local x,y=a.x,a.y
	if h == -1 then return x,y,false end
	if h == -2 then
		if a.target~=a.facing then
			y=math.max(0,math.min(0x1c00,y));turn(a,a.target)
		end
		return x,y,false
	end
	local speed=(a.has_ball and a.dribble or a.walk)+a.boost
	if h&32~=0 then speed=speed-((speed & 65535)>>2) end
	if h>64 and h<192 then x=s16(x-speed) elseif h<64 or h>192 then x=s16(x+speed) end
	if h>0 and h<128 then y=s16(y+speed) elseif h>128 then y=s16(y-speed) end
	a.target=h;turn(a,h)
	return x,math.max(0,math.min(0x1c00,y)),true
end

local new<const> = function(side,slot)
	local rows<const>: *u16 = geometry.formation
	local idx<const> = (side*11+slot)*3
	-- dc54 selects the ROM starting eleven, mirroring the X word for team 2.
	local x<const> = s16(side==0 and rows[idx+1] or -rows[idx+1])
	local walk<const> = (slot==10 and 23 or 28)+side
	local a<const> = {slot=slot,side=side,x=x,y=rows[idx+2],z=0,home_x=x,home_y=rows[idx+2],
		facing=0,target=0,walk=walk,dribble=walk-3,boost=0,has_ball=false,
		gait=0,moving=false,action=0,pose_pc=0,pose_wait=0,kit=side,approach=false}
	-- 9d2c..9d7e: the players nearest the spot walk in, not a loaded frame.
	if slot<10 and x>=0 and x<0x600 then a.x=x+0x600;a.target=128;a.approach=true
	elseif slot<10 and x<0 and x > -0x600 then a.x=x-0x600;a.target=0;a.approach=true end
	return a
end

local approach<const> = function(a,b)
	if a.approach then
		local dx<const>,dy<const> = geometry.vector(a.target,a.walk)
		a.x,a.y=s16(a.x+dx//65536),s16(a.y+dy//65536)
		turn(a,a.target)
		a.moving=true
		if ((a.home_x-a.x+0x30)&65535)<0x60 then a.approach=false end
	else
		a.x=a.home_x
		a.target=geometry.polar((b.x//65536)-a.x,(b.y//65536)-a.y)
		turn(a,a.target)
		a.moving=false
	end
end

local animate<const> = function(a)
	if a.moving then
		a.gait=a.gait+((a.walk+a.boost)>>3)
		if a.gait>=0x50 then a.gait=0 end
	else a.gait=1 end
end
return {new=new,approach=approach,move=move,turn=turn,animate=animate}
