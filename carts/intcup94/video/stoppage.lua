local fonts<const> = require('cartlib/text/font_catalog')
local list<const> = require('cartlib/gx/command_list')
local captions<const> = {}

-- Player instructions ONLY beyond a reconstructed route. Never replace
-- a goal, a coach panel or the moving score with a cart caption.
local init<const> = function()
	local font<const> = fonts.get('default')
	for phase=2,3 do
		local line<const> = {}
		local text<const> = phase==2 and 'START: NEW MATCH' or 'OUT   START: NEW MATCH'
		line.x=(320-fonts.write_glyph_range(font,text,1,#text,line))//2
		captions[phase]=line
	end
end
local draw<const> = function(batch,phase)
	local line<const> = captions[phase]
	batch:rect(line.x-8,99,328-line.x,121,0xff142332)
	for i=1,line.glyph_count do list.blit(line[i],batch,line.x+line.x_offsets[i],105) end
end
return {init=init,draw=draw}
