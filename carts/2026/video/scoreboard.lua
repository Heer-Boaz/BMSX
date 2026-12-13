local images<const> = require('video/illustrations')
local portraits<const> = require('content/portraits')
local art<const> = require('video/indexed')
local player_info<const> = require('video/player_info')
local reactions<const> = require('content/coach_reactions')
-- X starts at 16 times the original PF program column.
rodata caption_x: u8[] = {32,48,32,0,48,48,16}
local big<const> = 0x1880

local finish<const> = require('game/full_time')

local credit_panel<const> = function(batch,x,credits,tick)
	art.hud(batch,27,x,16)
	-- 1e38e: the World cabinet alternates CREDIT and INSERT COIN
	-- on its free-running 128-tick clock. A coin offers PUSH START.
	if (tick&127)<(credits==0 and 30 or 48) then
		art.hud(batch,31,x,24)
		art.hud(batch,32,x+16,32)
		art.hud(batch,32+credits,x+24,32)
	else art.hud(batch,credits~=0 and 30 or 29,x,24) end
end

local draw<const> = function(batch,match)
	local s<const>,f<const> = match.score,match.result
	local tick<const> = match.field_clock+match.tick-1
	-- 1f67c: only the displayed digits saturate at 99.
	local us<const>,fr<const> = math.min(s.goals[0],99),math.min(s.goals[1],99)
	if not match.special or match.special.hud then
		if us>=10 then
			art.hud(batch,us//10,48,0);art.hud(batch,us%10,80,0)
		else art.hud(batch,us,48,0) end
		if fr>=10 then art.hud(batch,fr//10,208,0) end
		art.hud(batch,fr%10,240,0)
		if not match.shootout then
			art.hud(batch,10+s.minutes,128,16);art.hud(batch,20,144,16)
			art.hud(batch,10+s.seconds//10,160,16);art.hud(batch,10+s.seconds%10,176,16)
		end
	end

	art.lighting(128)
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		local x<const> = port*272
		if pad.stage==1 then
			images.captain(batch,port,pad.member,x,16,port)
			art.draw(batch,0x1ca1,0,x,40,256,256)
		elseif pad.stage>=2 then
			art.hud(batch,21+s.flag,x,16);art.hud(batch,24+s.flag,x,32)
			art.draw(batch,0x1ca2+((tick//3)&1),0,x,16+pad.choice*16,256,256)
		elseif not pad.actor or f and (f.scene==finish.offer and f.age>=32 or f.scene==finish.refused)
			and f.paid&(1<<port)==0 then credit_panel(batch,x,match.credits,tick)
		else
			images.captain(batch,port,pad.portrait,x,16,port)
			if port==0 then art.hud(batch,28,0,16) else art.draw(batch,0x1ca0,0,x,16,256,256) end
		end
	end
	art.hud(batch,21+s.flag,0,0);art.hud(batch,24+s.flag,272,0)

	if match.special and not match.special.hud then return end
	-- The World PF letters cover FIX ink where DOUBLE HAT-TRICK overlaps it.
	if s.info.name then player_info.draw(batch,s.info) end
	for side=0,1 do
		local p<const> = s.panels[side]
		if p.frame~=-1 then
			local x,y=side==0 and 16 or 224,144
			local width,height=80,80
			if p.action==reactions.celebrate then
				-- 225b2: the three coach classes have different PF offsets.
				if p.coach==1 then x=x-16;width=112
				elseif p.coach==0 then y=y-32;height=112
				else y=y-48;height=128 end
			end
			local fade<const> = (s.age-34)//3
			-- The final coach frame can overlap the first tick of the next PF command.
			local delta<const> = fade>=0 and fade<15 and 16+fade*2 or 0
			images.panel(batch,portraits.coaches[p.frame],x,y,width,height,side,art.banks[0x100+side+delta])
		end
	end
	if s.caption>=10 then
		-- 233bc programs give the row and column of EACH printed line.
		local n<const> = s.caption-10
		local x<const> = (n==0 or n==3) and 96 or 32
		art.draw(batch,0x1b90+2*n,0,x+s.slide,n==1 and 64 or 96,256,256)
		if n==1 then art.draw(batch,0x1b93,0,160+s.slide,112,256,256) end
	elseif s.caption~=0 then
		local x<const> = caption_x[s.caption-1]
		if s.caption==1 and match.round~=1 then
			art.draw(batch,0x1b40+match.round-2,0,(match.round==7 and 0 or x)+s.slide,96,256,256)
		else art.draw(batch,0x189f+s.caption,0,x+s.slide,96,256,256) end
	elseif s.last_zoom>=0 and s.zoom>=0 then
		-- 61e/6cc: X scroll is explicitly a publication behind Y. The
		-- line zoom travels with X. 1d236: X=(342-149)*zoom; MAME F3
		-- starts its line fetch ten samples early. Y=(224-128)*zoom.
		local d<const> = s.last_zoom
		art.banner(batch,183*d-(47<<8),96*s.zoom-(47<<8),256-d)
	elseif (s.command==0x13 or s.command==0x14) and s.age>=3 and s.age<=124 then
		art.draw(batch,0x1ba0+(s.command-0x13),0,s.slide,0,256,256)
	elseif s.large then
		local x<const> = s.slide
		if us>=10 then art.draw(batch,big+us//10,0,x,64,256,256) end
		art.draw(batch,big+us%10,0,x+64,64,256,256);art.draw(batch,big+10,0,x+128,64,256,256)
		if fr>=10 then
			art.draw(batch,big+fr//10,0,x+192,64,256,256);art.draw(batch,big+fr%10,0,x+256,64,256,256)
		else art.draw(batch,big+fr,0,x+192,64,256,256) end
	end
end
return {draw=draw}
