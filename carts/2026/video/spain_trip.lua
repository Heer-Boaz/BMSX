local rom<const> = require('bmsx/assets')
local panel<const> = require('video/illustrations').panel
local info<const> = require('video/player_info')

-- Flat contact shadows stay on the quay when the cast leaves the ground.
local shadow<const> = function(batch, x, y, radius)
	local half<const> = radius // 2
	batch:quad(x-half,y-3, x+half,y-3, x-radius,y, x+radius,y, 0xff351926)
	batch:quad(x-radius,y, x+radius,y, x-half,y+3, x+half,y+3, 0xff351926)
end

local draw<const> = function(batch, match)
	local scene<const> = match.departure
	local coach_x<const> = math.round(scene.coach_x)
	local piet_x<const>, piet_y<const> = math.round(scene.piet_x), math.round(scene.piet_y)
	local guest_x<const> = math.round(scene.guest_x)
	panel(batch,rom.image_spanje_haven_addr,0,0,320,224,0)
	shadow(batch,coach_x+52,184,39)
	if scene.rim == 224 then shadow(batch,guest_x,186,32) end
	if piet_x > -112 and piet_x < 320 then shadow(batch,piet_x+56,191,48) end
	panel(batch,scene.coach,coach_x,79,112,112,0)
	panel(batch,scene.piet,piet_x,piet_y,112,112,0)
	if scene.guest ~= 0 then
		local size<const> = math.round(scene.guest_size)
		panel(batch,scene.guest,guest_x-size*51//112,math.round(scene.guest_y),size,size,0,nil,nil,scene.rim)
	end
	-- Passenger ticket in the same type as the stadium scoreboard.
	if not scene.ticket then return end
	batch:quad(69,199,258,199,62,217,251,217,0xffefb943)
	batch:quad(71,200,255,200,65,215,249,215,0xff182449)
	info.draw(batch,match.score.info,true)
end

return { draw = draw }
