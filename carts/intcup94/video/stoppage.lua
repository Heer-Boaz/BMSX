local fonts<const> = require('cartlib/text/font_catalog')
local list<const> = require('cartlib/gx/command_list')
local line<const> = {}

-- Player instruction for an out-of-play ball; goals resume in-match.
local init<const> = function()
	local font<const> = fonts.get('default')
	local text<const> = 'OUT   START: NEW MATCH'
	line.x=(320-fonts.write_glyph_range(font,text,1,#text,line))//2
end
local draw<const> = function(batch)
	batch:rect(line.x-8,99,328-line.x,121,0xff142332)
	for i=1,line.glyph_count do list.blit(line[i],batch,line.x+line.x_offsets[i],105) end
end
return {init=init,draw=draw}
