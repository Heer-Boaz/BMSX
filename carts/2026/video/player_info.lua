local rom<const> = require('bmsx/assets')
local gp0<const> = require('cartlib/gx/gp0')
local list<const> = require('cartlib/gx/command_list')
local image<const> = require('cartlib/gx/image')
local art<const> = require('video/indexed')
local labels<const> = require('game/player_info').labels
-- One 20-column FIX sheet. Retain the command tape only while both
-- the published stats and the admitted texture placement are unchanged.
bss tape: word[121]
local mode,gold,white,origin
local bound,issue,count,compact
local cell<const> = function(x,y,c,clut)
	local k<const> = c-32
	tape[count]=gp0.draw_raw_textured_rectangle_8x8|0x808080
	tape[count+1]=gp0.pair16(x,y)
	tape[count+2]=clut|(origin+gp0.uv(8*(k%20),8*(k//20)))
	count=count+3
end
local line<const> = function(x,y,addr,n,clut)
	local text<const>: *u8 = addr
	for i=0,n-1 do
		local c<const> = text[i]
		if c~=32 then cell(x+(i<<3),y,c,clut) end
	end
end
-- 24fe: unsigned byte, right aligned, no leading zeroes, including 100..255.
local byte_at<const> = function(right,y,n)
	if n>=100 then cell(right-16,y,48+n//100,gold) end
	if n>=10 then cell(right-8,y,48+(n//10)%10,gold) end
	cell(right,y,48+n%10,gold)
end
local draw<const> = function(batch,p,ribbon)
	local sheet<const>: *gx_image = image.acquire(batch,rom.image_hud_font_addr)
	local page<const>: *gx_page = sheet.page
	if bound~=p or issue~=p.issue or mode~=page.mode or gold~=page.clut or compact~=ribbon then
		mode,gold,white=page.mode,page.clut,art.banks[0x14a]
		origin=sheet.uv0
		tape[0]=gp0.draw_mode|mode
		bound,issue,count,compact=p,p.issue,1,ribbon
		if ribbon then
			line(80,204,p.country,3,gold)
			byte_at(120,204,p.shirt)
			line(136,204,p.name,13,white)
		else
			line(120,152,p.country,3,gold);line(160,152,labels,3,gold)
			byte_at(192,152,p.shirt)
			line(104,168,p.name,13,white)
			line(120,184,labels+3,6,gold);byte_at(184,184,p.goals)
			line(128,200,labels+9,5,gold);byte_at(184,200,p.fouls)
		end
	end
	if batch.word_count+count>batch.word_capacity then list.submit(batch) end
	list.append_fixed_tile_tape(batch,&tape[0],count,mode,0,0)
end
return {draw=draw}
