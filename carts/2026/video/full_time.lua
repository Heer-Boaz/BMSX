local images<const> = require('video/illustrations')
local portraits<const> = require('content/portraits')
local art<const> = require('video/indexed')
local finish<const> = require('game/full_time')
local clock<const> = function(batch,watch)
	local sec<const>,cent<const> = watch//10000,(watch//100)%100
	if sec>=10 then art.draw(batch,0x18c0+sec//10,0,144,176,256,256) end
	art.draw(batch,0x18c3+sec%10,0,152,176,256,256)
	art.draw(batch,0x18cd+cent//10,0,160,176,256,256)
	art.draw(batch,0x18d7+cent%10,0,168,176,256,256)
end
local on_pitch<const> = function(batch,f)
	if f.portrait<0 then return end
	-- The cabinet keeps the last pitch and sprite positions behind the
	-- continue overlay. ea62 changes the PF rectangle, not those actors.
	images.panel(batch,portraits.referee[f.portrait],96,48,128,96,0)
	if f.sign then images.panel(batch,'continue_sign',69,137,187,13,0) end
	if f.watch_on then
		art.draw(batch,0x15f0,0,160,216,256,256)
		clock(batch,f.watch)
	end
	if f.scene==finish.choice or f.confirmed then
		-- e860 scales both choices in; after confirmation only the
		-- unselected label shrinks (e912). The selected FIX border stays.
		if f.confirmed then
			art.draw(batch,0x15ec+f.choice,0,164,184,256,256)
			if f.scene==finish.choice then
				local unit<const> = 241-16*(f.age-f.confirmed)
				art.draw(batch,0x15ee+1-f.choice,0,164,f.choice==0 and 196 or 172,unit,unit)
			end
		else
			local unit<const> = math.min(256,16*(f.age+1))
			art.draw(batch,0x15ec,0,164,184,unit,unit)
			art.draw(batch,0x15ed,0,164,184,unit,unit)
		end
		if f.age>=16 or f.confirmed then art.draw(batch,0x18f2,0,112,f.choice==0 and 160 or 184,256,256) end
	end
end

local stadium<const> = function(batch,s)
	-- 29c30: two halves of each independently paletted tile strip.
	for i=0,2 do
		local y<const> = i==0 and -8 or (i==1 and 72 or 136)
		art.draw(batch,0x18b8+i,0,0,y,256,256)
		art.draw(batch,0x18b8+i,0,320,y,256,256,true)
	end
	if s.caption==7 then art.draw(batch,0x18a6,0,16+s.slide,96,256,256) end
end
return {on_pitch=on_pitch,stadium=stadium}
