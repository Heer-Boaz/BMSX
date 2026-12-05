local rom<const> = require('cartlib/rom_dir')
local camera<const> = require('video/camera')
local art<const> = require('video/indexed')
local s16<const> = require('game/words').signed16
local records<const>: *u16 = rom.resource('ic_touchline').addr

local boards<const> = function(m,batch)
	-- 21b30: boards span 0x480 world units. The sprite is anchored at the
	-- edge, not at the scene record's centre. Distant boards use separate art.
	for i=0,51,3 do
		local x<const>,y<const> = s16(records[i])-0x240,records[i+1]
		local sc,sx<const>,sy<const> = camera.project(m,x,y,0)
		local graphic
		if sc<=0x20000 then
			if ((sy+8)&65535)<0xf8 and ((sx+0x130)&65535)<0x1d0 then
				sc=sc*2;graphic=0x1399+records[i+2]
			end
		elseif ((sy+32)&65535)<0x110 and ((sx+0x1c0)&65535)<0x260 then
			graphic=0x138f+records[i+2]
		end
		if graphic then
			local unit<const> = 256-math.max(0,(0x40000-sc)//1024)
			art.draw(batch,graphic,0,160-sx,240-sy,unit,unit)
		end
	end
end

local posts<const> = function(m,batch)
	-- e2f4..e396: choose the goal on the camera side and project both posts.
	-- The net between them is a separate line-zoom playfield, not this sprite.
	local i<const> = m.scroll_x<0 and 57 or 54
	local x<const>,y<const> = s16(records[i]),records[i+1]
	for off=0,0x600,0x600 do
		local sc<const>,sx<const>,sy<const> = camera.project(m,x,y+off,0)
		if sc>0 and sx> -224 and sx<184 and sy<240 then
			-- 689a uses Y foreshortening for the posts, unlike the players' 68ca.
			local w<const> = 256-math.max(0,(0x40000-sc)//1024)
			local h<const> = math.min(256,(((((sc>>4)*m.tracking.sin)>>16)<<5)+1023)//1024)
			art.draw(batch,0x1472+records[i+2],0,160-sx,240-sy,w,h)
		end
	end
end
local bench<const> = function(m,batch)
	for i=1,6 do
		local c<const> = m.bench[i]
		if c.visible then
			local u<const> = 256-math.max(0,(0x40000-c.scale)//1024)
			art.draw(batch,c.pose,c.kit<<1,160-c.sx,240-c.sy,u,u)
		end
	end
end
return {boards=boards,posts=posts,bench=bench}
