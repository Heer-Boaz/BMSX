local rom<const> = require('bmsx/assets')
local list<const> = require('cartlib/gx/command_list')
local banks<const> = require('video/indexed').banks
local images<const> = require('video/illustrations')
local portraits<const> = require('content/portraits')
local captions<const> = require('content/announcements').captions
local tens<const> = {rom.image_watch_tens_1,rom.image_watch_tens_2}
local seconds<const> = {
	[0]=rom.image_watch_seconds_0, rom.image_watch_seconds_1, rom.image_watch_seconds_2,
	rom.image_watch_seconds_3, rom.image_watch_seconds_4, rom.image_watch_seconds_5,
	rom.image_watch_seconds_6, rom.image_watch_seconds_7, rom.image_watch_seconds_8,
	rom.image_watch_seconds_9,
}
local tenths<const> = {
	[0]=rom.image_watch_tenths_0, rom.image_watch_tenths_1, rom.image_watch_tenths_2,
	rom.image_watch_tenths_3, rom.image_watch_tenths_4, rom.image_watch_tenths_5,
	rom.image_watch_tenths_6, rom.image_watch_tenths_7, rom.image_watch_tenths_8,
	rom.image_watch_tenths_9,
}
local hundredths<const> = {
	[0]=rom.image_watch_hundredths_0, rom.image_watch_hundredths_1, rom.image_watch_hundredths_2,
	rom.image_watch_hundredths_3, rom.image_watch_hundredths_4, rom.image_watch_hundredths_5,
	rom.image_watch_hundredths_6, rom.image_watch_hundredths_7, rom.image_watch_hundredths_8,
	rom.image_watch_hundredths_9,
}
local clock<const> = function(batch,offer)
	-- e670 / e6c4: the bezel precedes the first counter digits by one turn.
	if offer.age==32 then return end
	images.panel(batch,rom.image_continue_watch,128,152,64,64,0)
	if offer.age==33 then return end
	local watch<const> = offer.watch
	local sec<const>,cent<const> = watch//10000,(watch//100)%100
	if sec>=10 then images.panel(batch,tens[sec//10],144,176,8,16,0) end
	images.panel(batch,seconds[sec%10],152,176,8,16,0)
	images.panel(batch,tenths[cent//10],160,176,8,16,0)
	images.panel(batch,hundredths[cent%10],168,176,8,16,0)
end

local choices<const> = {[0]=rom.image_continue_pk,rom.image_continue_normal}
-- The choices arrive from the centre of the menu. The rejected label
-- folds back onto its own centre without moving the selected row.
local label<const> = function(batch,index,scale,pivot)
	local left<const> = 164+((-48*scale) >>> 8)
	local top<const> = 164+24*index-pivot
	local y<const> = pivot+((top*scale) >>> 8)
	images.panel(batch,choices[index],left,y,164+((48*scale) >>> 8)-left,pivot+(((top+16)*scale) >>> 8)-y,0)
end

-- 22a42: four FIX outlines enter four turns apart. At the outer
-- boundary they merge into a single stationary outline.
local approach<const> = function(batch,age)
	if batch.word_count+48>batch.word_capacity then list.submit(batch) end
	for delay=0,12,4 do
		local r<const> = 2*(age+1-delay)
		if r<=0 then break end
		if delay==0 or r<42 then
			local radius<const> = math.min(42,r)
			local l<const>,t<const> = 160-radius,96-radius
			local right<const>,b<const> = 160+radius,96+radius
			batch:rect(l,t,right,t+1,0xffe4e4e4)
			batch:rect(l,b-1,right,b,0xffe4e4e4)
			batch:rect(l,t+1,l+1,b-1,0xffe4e4e4)
			batch:rect(right-1,t+1,right,b-1,0xffe4e4e4)
		end
	end
end

local on_pitch<const> = function(batch,f)
	if f.portrait<0 then
		if f.director.current_id=='offer' and f.age>0 then approach(batch,f.age) end
		return
	end
	-- The cabinet keeps the last pitch and sprite positions behind the
	-- continue overlay. ea62 changes the PF rectangle, not those actors.
	images.panel(batch,portraits.referee[f.portrait],96,48,128,96,0)
	if f.sign then images.panel(batch,rom.image_continue_sign,69,137,187,13,0) end
	if f.watch_on then clock(batch,f) end
	if f.choice == nil then return end
	if f.open_scale then
		label(batch,0,f.open_scale,184)
		label(batch,1,f.open_scale,184)
		return
	end
	images.panel(batch,choices[f.choice],116,164+24*f.choice,96,16,0)
	if f.other_scale>0 then label(batch,1-f.choice,f.other_scale,196-24*f.choice) end
	images.panel(batch,rom.image_continue_border,112,160+24*f.choice,104,24,0,nil,banks[0x190+f.border_phase])
end

local stadium<const> = function(batch,s)
	images.panel(batch,rom.image_game_over_stadium,0,0,320,224,0)
	if s.caption==7 then
		local c<const> = captions[s.caption]
		images.panel(batch,c.image,c.x+s.slide,c.y,c.w,c.h,0)
	end
end
return {on_pitch=on_pitch,stadium=stadium}
