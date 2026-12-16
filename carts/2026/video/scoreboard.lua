local orders<const> = require('video/special_menu')
local rom<const> = require('bmsx/assets')
local images<const> = require('video/illustrations')
local portraits<const> = require('content/portraits')
local art<const> = require('video/indexed')
local player_info<const> = require('video/player_info')
local reactions<const> = require('content/coach_reactions')
local announcements<const> = require('content/announcements')
local digits<const> = announcements.digits
local hud<const> = require('content/hud')
local credits_font<const> = require('content/selection').credits

local credit_panel<const> = function(batch,x,match,tick)
	images.panel(batch,rom.image_hud_vacant_addr,x,16,48,32,0)
	-- The second offer clears both WAIT rows. The FIX task writes
	-- again only on its next CREDIT or INSERT COIN strobe.
	local f<const> = match.result
	if match.shootout and match.shootout.finished and f.director.current_id=='offer' and f.age>0 then
		local phase<const> = tick&127
		if match.credits==0 and f.age<=(phase>=30 and phase-30 or phase) then return end
	end
	-- 1e38e: the World cabinet alternates CREDIT and INSERT COIN
	-- on its free-running 128-tick clock. A coin offers PUSH START.
	-- 1e4d4: while the penalty pair owns the field, even an empty
	-- credit counter stays up for 48 ticks, followed by WAIT.
	local credits<const> = match.credits
	local waiting<const> = match.shootout and not match.shootout.finished
	if (tick&127)<((waiting or credits~=0) and 48 or 30) then
		images.panel(batch,rom.image_hud_credit_addr,x,24,48,8,0)
		images.panel(batch,credits_font[0],x+16,32,8,8,0)
		images.panel(batch,credits_font[credits],x+24,32,8,8,0)
	elseif waiting then images.panel(batch,rom.image_hud_wait_addr,x,24,48,8,0)
	else images.panel(batch,credits~=0 and rom.image_hud_start_addr or rom.image_hud_insert_addr,x,24,48,16,0) end
end

-- The zoom is clipped and split at texture pages by the panel renderer.
local goal<const> = function(batch,sx,sy,step)
	images.panel(batch,rom.image_hud_goal_addr,-(sx//step),-(sy//step),(240<<8)//step,(96<<8)//step,0)
end

local draw<const> = function(batch,match,tint)
	local s<const>,f<const> = match.score,match.result
	local tick<const> = match.field_clock+match.tick-1
	if match.cup.special_menu and not f and not match.shootout and not match.special then orders.draw(match,batch,tick) end
	-- 1f67c: only the displayed digits saturate at 99.
	local us<const>,fr<const> = math.min(s.goals[0],99),math.min(s.goals[1],99)
	if not match.special or match.special.hud then
		if us>=10 then images.panel(batch,hud.score[us//10],48,0,32,48,0,tint) end
		images.panel(batch,hud.score[us%10],us>=10 and 80 or 48,0,32,48,0,tint)
		if fr>=10 then images.panel(batch,hud.score[fr//10],208,0,32,48,0,tint) end
		images.panel(batch,hud.score[fr%10],240,0,32,48,0,tint)
		if not match.shootout then
			images.panel(batch,hud.clock[s.minutes],128,16,16,16,0,tint)
			images.panel(batch,rom.image_hud_colon_addr,144,16,16,16,0,tint)
			images.panel(batch,hud.clock[s.seconds//10],160,16,16,16,0,tint)
			images.panel(batch,hud.clock[s.seconds%10],176,16,16,16,0,tint)
		end
	end

	local home<const> = 3*match.teams[0].id
	local away<const> = 3*match.teams[1].id
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		local x<const> = port*272
		local station<const> = match.stations[port]
		local selection<const> = station.director.current_id
		if selection == 'member' then
			images.captain(batch,port,pad.member,x,16,port)
			images.panel(batch,rom.image_hud_select_addr,x,40,48,8,0)
		elseif selection == 'team' or selection == 'confirming' then
			-- 1E5E0 draws the first flag poses once, independently of the score.
			images.panel(batch,hud.flags[home],x,16,48,16,0)
			images.panel(batch,hud.flags[away],x,32,48,16,0)
			if station.cursor then
				images.panel(batch,hud.cursor[station.cursor],x,16+station.choice*16,48,16,0)
			end
		elseif pad.actor and f and f.director.current_id=='offer' and f.age>0 and f.portrait<0 then
			images.panel(batch,rom.image_hud_vacant_addr,x,16,48,32,0)
		elseif not pad.actor or f and (f.director.current_id=='offer' and f.watch_on or f.director.current_id=='refused')
			and f.paid&(1<<port)==0 then credit_panel(batch,x,match,tick)
		else
			images.captain(batch,port,pad.portrait,x,16,port)
			images.panel(batch,hud.seats[port],x,16,48,32,0)
		end
	end
	images.panel(batch,hud.flags[home+s.flag],0,0,48,16,0)
	images.panel(batch,hud.flags[away+s.flag],272,0,48,16,0)

	if match.order_time>0 or match.special and not match.special.hud then return end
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
			local fade<const> = s.coach_fade
			-- The final coach frame can overlap the first tick of the next PF command.
			local delta<const> = fade>=0 and fade<15 and 16+fade*2 or 0
			images.panel(batch,portraits.coaches[p.frame],x,y,width,height,side,nil,art.banks[0x100+side+delta])
		end
	end
	if s.caption==1 then
		local final<const> = match.is_final
		images.panel(batch,final and announcements.final or announcements.rounds[match.round],(final and 0 or 32)+s.slide,96,final and 288 or 256,48,0)
	elseif s.caption~=0 then
		local c<const> = announcements.captions[s.caption]
		images.panel(batch,c.image,c.x+s.slide,c.y,c.w,c.h,0)
	elseif s.last_zoom>=0 and s.zoom>=0 then
		-- 61e/6cc: X scroll is explicitly a publication behind Y. The
		-- line zoom travels with X. 1d236: X=(342-149)*zoom; MAME F3
		-- starts its line fetch ten samples early. Y=(224-128)*zoom.
		local d<const> = s.last_zoom
		goal(batch,183*d-(47<<8),96*s.zoom-(47<<8),256-d)
	elseif s.banner then
		local banner<const> = s.banner
		images.panel(batch,banner.image,banner.x+s.slide,banner.y,banner.w,banner.h,0)
	elseif s.large then
		local x<const> = s.slide
		if us>=10 then images.panel(batch,digits[us//10],x,64,64,80,0) end
		images.panel(batch,digits[us%10],x+64,64,64,80,0);images.panel(batch,rom.image_score_separator_addr,x+128,64,64,80,0)
		if fr>=10 then
			images.panel(batch,digits[fr//10],x+192,64,64,80,0);images.panel(batch,digits[fr%10],x+256,64,64,80,0)
		else images.panel(batch,digits[fr],x+192,64,64,80,0) end
	end
end
return {draw=draw}
