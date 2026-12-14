local rom<const> = require('bmsx/assets')
local images<const> = require('video/illustrations')
local image<const> = require('cartlib/gx/image')
local selection<const> = require('video/selection')
local cabinet_screens<const> = require('game/cabinet')
local digits<const> = {
	[0]=rom.image_menu_digit_0_addr, rom.image_menu_digit_1_addr, rom.image_menu_digit_2_addr,
	rom.image_menu_digit_3_addr, rom.image_menu_digit_4_addr, rom.image_menu_digit_5_addr,
	rom.image_menu_digit_6_addr, rom.image_menu_digit_7_addr, rom.image_menu_digit_8_addr,
	rom.image_menu_digit_9_addr,
}
local draw<const> = function(batch,cabinet)
	if cabinet.phase==cabinet_screens.choose then selection.draw(batch,cabinet);return end
	if cabinet.phase==cabinet_screens.start then
		images.background(batch,cabinet.tick)
		images.panel(batch,rom.image_menu_start_1_addr,88,112,160,8,0)
		images.panel(batch,rom.image_menu_start_2_addr,88,128,160,8,0)
		images.panel(batch,rom.image_menu_credit_addr,256,208,56,8,0)
		images.panel(batch,digits[cabinet.credits],312,208,8,8,0)
		return
	end
	local pattern<const> = image.acquire(batch,rom.image_title_pattern_addr)
	for row=0,6 do
		local x=(row&1==0 and 28+(cabinet.tick>>1) or 7-((cabinet.tick+1)>>1))%96-96
		while x<320 do image.blit(pattern,batch,x,row*32);x=x+96 end
	end
	images.panel(batch,rom.image_title_player_addr,128,15,192,208,0)
	images.panel(batch,rom.image_title_logo_addr,0,0,320,80,0)
	images.panel(batch,rom.image_title_year_addr,112,32,96,64,0)
	images.panel(batch,rom.image_title_publisher_addr,96,166,112,32,0)
	images.panel(batch,rom.image_title_copyright_0_addr,40,200,224,8,0)
	images.panel(batch,rom.image_title_copyright_1_addr,80,208,152,8,0)
end
return {draw=draw}
