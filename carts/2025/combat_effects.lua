local gp0<const> = require('cartlib/gx/gp0')
local affine_batch<const> = require('cartlib/gx/affine_batch')
local easing<const> = require('cartlib/easing')
local layout<const> = require('pietsona_font').heading
local effects<const> = {}
local banner<const> = layout('DE STRIJD BEGINT!')
local cream<const> = 0xffffe2ad
local orange<const> = 0xffed803b

-- Fixed outward directions. Age, position and radius are sampled from the
-- timeline, so a skip or a replay never leaves a particle simulation behind.
local dx<const> = { 1, 0.8, 0.3, -0.3, -0.8, -1, -0.8, -0.3, 0.3, 0.8 }
local dy<const> = { 0, 0.6, 0.95, 0.95, 0.6, 0, -0.6, -0.95, -0.95, -0.6 }

function effects.rays(draw, x, y, age, radius, length, tint)
	for i = 1, #dx do
		local ux<const>, uy<const> = dx[i], dy[i]
		local r<const> = radius * ((age + i*3) % 8) / 8
		local px<const>, py<const> = x + ux*r, y + uy*r
		draw:triangle(px,py,px+ux*length-uy*2,py+uy*length+ux*2,
			px+ux*length+uy*2,py+uy*length-ux*2,tint)
	end
end

function effects.intro(layer, draw)
	local frame<const> = layer.frame
	effects.rays(draw,160,120,frame,176,48,p3_cyan_color)
	local offset = 0
	local departure<const> = combat_intro_maya_b_frames + combat_intro_reveal_frames - 12
	if frame < 8 then
		offset = 320*(1-easing.ease_out_quad(frame/8))
	elseif frame > departure then
		offset = -320*easing.smoothstep((frame-departure)/11)
	end
	draw:quad(offset,139,offset+320,83,offset,177,offset+320,121,p3_blue_color)
	draw:quad(offset,133,offset+320,77,offset,137,offset+320,81,p3_gold_color)
	draw:quad(offset,177,offset+320,121,offset,179,offset+320,123,p3_cyan_color)
	affine_batch.glyph_span(draw,banner,banner.x_offsets,1,banner.glyph_count,
		2,-0.35,0,2,offset+160-banner.width,122+banner.width*0.175,p3_white_color)
end

local flash<const> = { 0xff303030, 0xff969696, 0xffffffff, 0xffcccccc, 0xff777777, 0xff303030 }

function effects.burst(layer, draw)
	local frame<const> = layer.frame
	local remaining<const> = combat_all_out_frame_count - frame
	local x<const>, y<const> = layer.x, layer.y
	if remaining > 3 then
		for i = 1, #dx do
			local age<const> = (frame+5*i)%14
			local radius<const> = 52 + age*5
			local px<const> = x + dx[i]*radius
			local py<const> = y + dy[i]*radius*0.75 - age*2
			local r<const> = math.min(age+2,14-age,remaining)*1.5
			if i % 2 == 0 then
				draw:quad(px-r,py-r/2,px+r,py-r/2,px-r,py+r/2,px+r,py+r/2,orange)
				draw:quad(px-r/2,py-r,px+r/2,py-r,px-r,py-r/2,px+r,py-r/2,cream)
				draw:quad(px-r,py+r/2,px+r,py+r/2,px-r/2,py+r,px+r/2,py+r,orange)
			else
				draw:quad(px,py-r*2,px+2,py,px-2,py,px,py+r*2,p3_gold_color)
				draw:quad(px-r,py,px,py-2,px,py+2,px+r,py,p3_white_color)
			end
		end
		effects.rays(draw,x,y,frame,128,26,cream)
	end
	if remaining <= #flash then
		draw:mode(gp0.draw_mode_blend_add)
		draw:semitransparent_rect(0,0,320,240,flash[#flash-remaining+1])
	end
end

return effects
