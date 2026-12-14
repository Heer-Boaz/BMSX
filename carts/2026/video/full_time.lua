local rom<const> = require('bmsx/assets')
local images<const> = require('video/illustrations')
local portraits<const> = require('content/portraits')
local captions<const> = require('content/announcements').captions
local finish<const> = require('game/full_time')
local tens<const> = {rom.image_watch_tens_1_addr,rom.image_watch_tens_2_addr}
local seconds<const> = {
	[0]=rom.image_watch_seconds_0_addr, rom.image_watch_seconds_1_addr, rom.image_watch_seconds_2_addr,
	rom.image_watch_seconds_3_addr, rom.image_watch_seconds_4_addr, rom.image_watch_seconds_5_addr,
	rom.image_watch_seconds_6_addr, rom.image_watch_seconds_7_addr, rom.image_watch_seconds_8_addr,
	rom.image_watch_seconds_9_addr,
}
local tenths<const> = {
	[0]=rom.image_watch_tenths_0_addr, rom.image_watch_tenths_1_addr, rom.image_watch_tenths_2_addr,
	rom.image_watch_tenths_3_addr, rom.image_watch_tenths_4_addr, rom.image_watch_tenths_5_addr,
	rom.image_watch_tenths_6_addr, rom.image_watch_tenths_7_addr, rom.image_watch_tenths_8_addr,
	rom.image_watch_tenths_9_addr,
}
local hundredths<const> = {
	[0]=rom.image_watch_hundredths_0_addr, rom.image_watch_hundredths_1_addr, rom.image_watch_hundredths_2_addr,
	rom.image_watch_hundredths_3_addr, rom.image_watch_hundredths_4_addr, rom.image_watch_hundredths_5_addr,
	rom.image_watch_hundredths_6_addr, rom.image_watch_hundredths_7_addr, rom.image_watch_hundredths_8_addr,
	rom.image_watch_hundredths_9_addr,
}
local clock<const> = function(batch,watch)
	local sec<const>,cent<const> = watch//10000,(watch//100)%100
	images.panel(batch,rom.image_continue_watch_addr,128,152,64,64,0)
	if sec>=10 then images.panel(batch,tens[sec//10],144,176,8,16,0) end
	images.panel(batch,seconds[sec%10],152,176,8,16,0)
	images.panel(batch,tenths[cent//10],160,176,8,16,0)
	images.panel(batch,hundredths[cent%10],168,176,8,16,0)
end

local choices<const> = {[0]=rom.image_continue_pk_addr,rom.image_continue_normal_addr}
-- The choices arrive from the centre of the menu. The rejected label
-- folds back onto its own centre without moving the selected row.
local label<const> = function(batch,index,scale,pivot)
	local left<const> = 164+(-48*scale)//256
	local top<const> = 164+24*index-pivot
	local y<const> = pivot+(top*scale)//256
	images.panel(batch,choices[index],left,y,164+(48*scale)//256-left,pivot+((top+16)*scale)//256-y,0)
end

local on_pitch<const> = function(batch,f)
	if f.portrait<0 then return end
	-- The cabinet keeps the last pitch and sprite positions behind the
	-- continue overlay. ea62 changes the PF rectangle, not those actors.
	images.panel(batch,portraits.referee[f.portrait],96,48,128,96,0)
	if f.sign then images.panel(batch,rom.image_continue_sign_addr,69,137,187,13,0) end
	if f.watch_on then clock(batch,f.watch) end
	if f.scene==finish.choice or f.confirmed then
		if f.confirmed then
			images.panel(batch,choices[f.choice],116,164+24*f.choice,96,16,0)
			if f.scene==finish.choice then
				label(batch,1-f.choice,241-16*(f.age-f.confirmed),196-24*f.choice)
			end
		else
			local scale<const> = math.min(256,16*(f.age+1))
			label(batch,0,scale,184)
			label(batch,1,scale,184)
		end
		if f.age>=16 or f.confirmed then images.panel(batch,rom.image_continue_border_addr,112,160+24*f.choice,104,24,0) end
	end
end

local stadium<const> = function(batch,s)
	images.panel(batch,rom.image_game_over_stadium_addr,0,0,320,224,0)
	if s.caption==7 then
		local c<const> = captions[s.caption]
		images.panel(batch,c.image,c.x+s.slide,c.y,c.w,c.h,0)
	end
end
return {on_pitch=on_pitch,stadium=stadium}
