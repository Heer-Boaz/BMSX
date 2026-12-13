local images<const> = require('video/illustrations')
local image<const> = require('cartlib/gx/image')
local selection<const> = require('video/selection')
local cabinet_screens<const> = require('game/cabinet')
local digits<const> = {}
for i=0,9 do digits[i]='menu_digit_'..i end

local draw<const> = function(batch,cabinet)
	if cabinet.phase==cabinet_screens.choose then selection.draw(batch,cabinet);return end
	if cabinet.phase==cabinet_screens.start then
		images.background(batch,cabinet.tick)
		images.panel(batch,'menu_start_1',88,112,160,8,0)
		images.panel(batch,'menu_start_2',88,128,160,8,0)
		images.panel(batch,'menu_credit',256,208,56,8,0)
		images.panel(batch,digits[cabinet.credits],312,208,8,8,0)
		return
	end
	local pattern<const> = image.acquire(batch,'title_pattern')
	for row=0,6 do
		local x=(row&1==0 and 28+(cabinet.tick>>1) or 7-((cabinet.tick+1)>>1))%96-96
		while x<320 do pattern:blit(batch,x,row*32);x=x+96 end
	end
	images.panel(batch,'title_player',128,15,192,208,0)
	images.panel(batch,'title_logo',0,0,320,80,0)
	images.panel(batch,'title_year',112,32,96,64,0)
	images.panel(batch,'title_publisher',96,166,112,32,0)
	images.panel(batch,'title_copyright_0',40,200,224,8,0)
	images.panel(batch,'title_copyright_1',80,208,152,8,0)
end
return {draw=draw}
