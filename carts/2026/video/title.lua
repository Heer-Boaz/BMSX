local stars<const> = require('video/title_stars')
local rom<const> = require('bmsx/assets')
local images<const> = require('video/illustrations')
local image<const> = require('cartlib/gx/image')
local art<const> = require('video/indexed')
local gp0<const> = require('cartlib/gx/gp0')
local list<const> = require('cartlib/gx/command_list')
local selection<const> = require('video/selection')
local digits<const> = {
	[0]=rom.image_menu_digit_0_addr, rom.image_menu_digit_1_addr, rom.image_menu_digit_2_addr,
	rom.image_menu_digit_3_addr, rom.image_menu_digit_4_addr, rom.image_menu_digit_5_addr,
	rom.image_menu_digit_6_addr, rom.image_menu_digit_7_addr, rom.image_menu_digit_8_addr,
	rom.image_menu_digit_9_addr,
}
-- 39f46 / 3a030: alternating 32-line bands. Integrate the row speed
-- in 1/32 pixels: 4 pixels per turn, then 57 steps down to half a pixel.
local bands<const> = function(batch,tick)
	local elapsed<const> = tick-3
	if elapsed<0 then return end
	local brake<const> = math.min(57,math.max(0,elapsed-97))
	local distance<const> = math.min(154,elapsed)*128-brake*(brake-1)+math.max(0,elapsed-154)*16
	local right<const>,left<const> = 1+(distance+31)//32,321-distance//32
	local pattern<const> = image.acquire(batch,rom.image_title_pattern_addr)
	if batch.word_count+175>batch.word_capacity then list.submit(batch) end
	for row=0,6 do
		local even<const> = row&1==0
		local x = even and right%96-96 or math.max(left,left%96-96)
		local stop<const> = even and math.min(320,right) or 320
		while x<stop do image.blit(pattern,batch,x,row*32);x=x+96 end
	end
end

-- 3a23a / 3a288: the ball leads the logo by one turn. After the
-- horizontal velocity crosses zero the logo rebounds at three pixels.
local heading<const> = function(batch,n)
	local x=0
	if n<80 then
		local t<const> = math.min(n,70)
		local back<const> = n-t
		local travel<const> = 416*t-3*t*(t-1)-96*back-3*back*(back-1)
		x=-421+(travel+31)//32
		if n<42 then
			art.draw(batch,0x62+(((14-n)>>2)&3),0,-37+(travel+416-6*n+31)//32,64,256,256)
		end
	end
	images.panel(batch,rom.image_title_logo_addr,x,0,320,80,0)
end

-- 3a572: the settled rows share one blit. The remaining visible rows
-- enter eight pixels apart as the line-scroll boundary moves down.
local year<const> = function(batch,tick)
	local rows<const> = tick-331
	if rows>=64 then
		images.panel(batch,rom.image_title_year_addr,112,32,96,64,0)
		return
	end
	if rows<=-25 then return end
	local src<const> = image.acquire(batch,rom.image_title_year_addr)
	if batch.word_count+105>batch.word_capacity then list.submit(batch) end
	if rows>0 then image.draw_source_rect(src,batch,0,0,96,rows,112,32,0xffffffff,0,0) end
	for y=math.max(rows,0),math.min(63,rows+24) do
		image.draw_source_rect(src,batch,0,y,96,1,112-8*(y-rows+1),32+y,0xffffffff,0,0)
	end
end

local animation<const> = function(batch,cabinet,tick)
	if cabinet.selection then selection.draw(batch,cabinet);return end
	if cabinet.credits~=0 then
		if cabinet.tick<0 then return end
		images.background(batch,cabinet.tick,0x152)
		if cabinet.tick<3 then return end
		images.panel(batch,rom.image_menu_start_1_addr,88,116,160,8,0)
		images.panel(batch,rom.image_menu_start_2_addr,88,132,160,8,0)
		images.panel(batch,rom.image_menu_credit_addr,256,212,56,8,0)
		images.panel(batch,digits[cabinet.credits],312,212,8,8,0)
		return
	end
	bands(batch,tick)
	if tick<213 then return end
	-- 3a51a: the player slides in behind the lettering.
	if tick>278 then images.panel(batch,rom.image_title_player_addr,128+8*math.max(0,302-tick),15,192,208,0) end
	heading(batch,tick-213)
	if tick>=214 and tick<275 then stars.draw(batch,tick-213) end
	year(batch,tick)
	if tick<406 then return end
	images.panel(batch,rom.image_title_publisher_addr,96,166,112,32,0)
	images.panel(batch,rom.image_title_copyright_0_addr,40,200,224,8,0)
	images.panel(batch,rom.image_title_copyright_1_addr,80,208,152,8,0)
end
-- 8A32: the PIC decoder fills the inverted picture from the bottom.
-- Completed lines per World turn, before the 300-turn hold at 8A42.
rodata revealed: u8[] = {
	0,0,0,0,2,6,8,13,18,24,29,34,39,44,49,55,60,65,70,75,80,84,89,94,99,
	105,109,114,118,123,127,132,137,142,147,152,158,163,168,172,177,182,187,192,197,202,208,213,219,
}

local draw<const> = function(batch,cabinet)
	if cabinet:has_tag('publisher_intro') then
		images.panel(batch,rom.image_publisher_addr,88,32,144,160,0,cabinet.publisher_tint)
		return
	end
	if cabinet:has_tag('secret_picture') then
		local age<const> = cabinet.timelines:get('selection_board').head
		if age>=379 then return end
		if age<49 then
			animation(batch,cabinet,cabinet.tick-age)
			local rows<const> = revealed[age]
			if rows==0 then return end
			-- Last layer of this frame: clip all texture pages with one command.
			if batch.word_count==batch.word_capacity then list.submit(batch) end
			local words<const>: *word = batch.words
			words[batch.word_count]=gp0.drawing_area_top_left | batch.target_x | ((batch.target_y+8+224-rows)<<10)
			batch.word_count=batch.word_count+1
		end
		images.panel(batch,rom.image_title_secret_addr,0,0,320,224,0)
		-- 8A4C: FF080010 subtracts eight per channel on each turn.
		if age>=349 then
			if batch.word_count+4>batch.word_capacity then list.submit(batch) end
			batch:mode(gp0.draw_mode_blend_subtract)
			batch:semitransparent_rect(0,0,320,224,(age-348)*0x080808)
		end
		return
	end
	animation(batch,cabinet,cabinet.tick)
	if cabinet:has_tag('title_visitor') then
		local x<const> = math.max(224,352-4*(cabinet.tick-cabinet.visitor_start))
		images.panel(batch,rom.image_title_visitor_addr,x,96,96,128,0)
	end
end
return {draw=draw}
