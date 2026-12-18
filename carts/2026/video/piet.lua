local panel<const> = require('video/illustrations').panel
local art<const> = require('video/indexed')
local kit<const> = require('content/footballer_poses')

-- The boots sit at row 56 of each 64x64 cel; a standing field player
-- measures 84 pixels. Draw the passenger behind the lip at Piet's depth.
local draw<const> = function(batch,piet,x,y,unit)
	local size<const> = (96*unit)>>8
	local player<const> = piet.player
	local rim_x<const> = x+piet.direction*((size*3)>>4)
	art.draw(batch,kit.ground_shadow,0,x,y,unit,unit)
	if piet.tuck>0 then
		local fraction<const> = math.round(piet.tuck)
		local scale<const> = (unit*fraction)>>8
		local ground<const> = 240-player.screen_y
		local rim_y<const> = y-((30*unit)>>8)
		local seat<const> = rim_y+((ground-rim_y)*fraction>>8)
		art.draw(batch,player.graphic,player.kit<<1,rim_x,seat,scale,scale)
	elseif piet.peek>0 then
		local head_y<const> = y+((56-math.round(piet.peek))*unit>>8)
		art.draw(batch,kit.peeking_head,player.kit<<1,rim_x,head_y,unit,unit)
	end
	panel(batch,piet.cel,x-(size >>> 1),y-((size*7) >>> 3),size,size,piet.direction==1 and 0 or 1)
end

return {draw=draw}
