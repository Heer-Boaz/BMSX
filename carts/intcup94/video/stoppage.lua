local fonts<const> = require('cartlib/text/font_catalog')
local list<const> = require('cartlib/gx/command_list')
local captions<const> = {}

-- Player instruction at the boundary of the currently playable route.
-- This is a cart message, not a reconstruction of the arcade coach scene.
local init<const> = function()
	local font<const> = fonts.get('default')
	for phase=2,4 do
		local text<const> = phase==2 and 'GOAL!  START: KICK OFF' or (phase==3 and 'OUT  START: KICK OFF' or 'KEEPER BALL  START: KICK OFF')
		local line<const> = {}
		local width<const> = fonts.write_glyph_range(font,text,1,#text,line)
		line.x=(320-width)//2
		captions[phase]=line
	end
end

local draw<const> = function(batch,phase)
	local line<const> = captions[phase]
	batch:rect(line.x-8,99,328-line.x,121,0xff142332)
	for i=1,line.glyph_count do list.blit(line[i],batch,line.x+line.x_offsets[i],105) end
end
return {init=init,draw=draw}
