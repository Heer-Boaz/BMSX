local rom<const> = require('bmsx/assets')
local images<const> = require('video/illustrations')

-- The GPU scales each complete credit panel about the same pivot.
local block<const> = function(batch,page,width,scale,cy,tint)
	local w<const> = width*scale//256
	local y<const> = cy+(page.y-cy)*scale//256
	images.panel(batch,page.image,(320-w)//2,y,w,page.h*scale//256,0,tint)
end

local draw<const> = function(batch,f,level)
	local tint<const> = level==8 and 0xffffffff or 0xff000000|level*0x202020
	local scale<const> = 65536//(256-math.min(255,f.credit_zoom))
	if f.names then block(batch,f.names,320,scale,f.pivot_y,tint) end
	if f.heading then
		local step<const> = f.heading_step
		if step~=0 then
			-- 1d216 keeps the heading baseline twenty rows below its top.
			local page<const> = f.heading
			images.panel(batch,page.image,32,page.y+20-(20*32)//step,256,(page.h*32)//step,0,tint)
		else
			block(batch,f.heading,256,scale,f.pivot_y,tint)
		end
	end
	if f.publisher then images.panel(batch,rom.image_credit_publisher_addr,32,112,112,32,0,tint) end
end
return {draw=draw}
