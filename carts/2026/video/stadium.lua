local rom<const> = require('bmsx/assets')
local camera<const> = require('video/camera')
local art<const> = require('video/indexed')
local s16<const> = require('game/words').signed16
local records<const>: *u16 = rom.bin_ic_touchline_addr

local boards<const> = function(match,batch)
	-- 21b30: boards span 0x480 world units. The sprite is anchored at the
	-- edge, not at the scene record's centre. Distant boards use separate art.
	for i=0,51,3 do
		local x<const>,y<const> = s16(records[i])-0x240,records[i+1]
		local sc,sx<const>,sy<const> = camera.project(match,x,y,0)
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

-- e2f4/e34e queue two separate sprites with their own world depth.
-- e3ee connects the lifted endpoints with PF3 only if the far end
-- was admitted. Reuse these two projected records across the painter pass.
local posts<const> = {{},{}}
local project_goals<const> = function(match)
	local i<const> = match.scroll_x<0 and 57 or 54
	local x<const>,y<const> = s16(records[i]),records[i+1]
	for j=1,2 do
		local p<const> = posts[j]
		p.depth=y+(j-1)*0x600
		local sc<const>,sx<const>,sy<const> = camera.project(match,x,p.depth,0)
		p.scale,p.x,p.y=sc,160-sx,240-sy
		-- 689a multiplies the low word after shifting. The two roof
		-- endpoints use different datapaths: e336 multiplies long,
		-- e3f4 multiplies a word after dividing the height by four.
		local vertical<const> = ((((sc>>4)&65535)*match.tracking.sin)>>16)<<5
		local lift<const> = j==1 and vertical*40 or ((vertical>>2)&65535)*160
		p.roof=p.y-(lift>>16)
		p.h=math.min(256,(vertical+1023)//1024)
		p.visible=sc>0 and sx> -224 and sx<(j==1 and 168 or 184) and sy<240
	end
	return records[i+2]
end
local draw_post<const> = function(batch,variant,p)
	local unit<const> = 256-math.max(0,(0x40000-p.scale)//1024)
	art.draw(batch,0x1472+variant,0,p.x,p.y,unit,p.h)
end
local bench<const> = function(match,batch)
	for i=1,6 do
		local c<const> = match.bench[i]
		if c.visible then
			local u<const> = 256-math.max(0,(0x40000-c.scale)//1024)
			art.draw(batch,c.pose,c.kit<<1,160-c.sx,240-c.sy,u,u)
		end
	end
end
return {boards=boards,posts=posts,draw_post=draw_post,project_goals=project_goals,bench=bench}
