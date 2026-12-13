local images<const> = require('video/illustrations')
local portraits<const> = require('content/portraits')
local art<const> = require('video/indexed')
local player_info<const> = require('video/player_info')
local reactions<const> = require('content/coach_reactions')
local announcements<const> = require('content/announcements')
local digits<const> = announcements.digits
local hud<const> = require('content/hud')
local credits_font<const> = require('content/selection').credits
local image<const> = require('cartlib/gx/image')
local list<const> = require('cartlib/gx/command_list')

local finish<const> = require('game/full_time')

local credit_panel<const> = function(batch,x,credits,tick)
	images.panel(batch,'hud_vacant',x,16,48,32,0)
	-- 1e38e: the World cabinet alternates CREDIT and INSERT COIN
	-- on its free-running 128-tick clock. A coin offers PUSH START.
	if (tick&127)<(credits==0 and 30 or 48) then
		images.panel(batch,'hud_credit',x,24,48,8,0)
		images.panel(batch,credits_font[0],x+16,32,8,8,0)
		images.panel(batch,credits_font[credits],x+24,32,8,8,0)
	else images.panel(batch,credits~=0 and 'hud_start' or 'hud_insert',x,24,48,16,0) end
end

-- The GOAL lens starts at up to 128x. Intersect each texture page with
-- the viewport in lens space before projecting its first and last samples.
local goal<const> = function(batch,sx,sy,step)
	local src<const> = image.acquire(batch,'hud_goal')
	local tiles<const> = src._tiles
	local w<const>,h<const> = 240<<8,96<<8
	local dx<const>,dy<const> = step*src.width,step*src.height
	for i=1,tiles and #tiles or 1 do
		local page<const> = tiles and tiles[i] or src
		local x<const> = sx*src.width-(tiles and page.offset_x*w or 0)
		local y<const> = sy*src.height-(tiles and page.offset_y*h or 0)
		local left<const>,right<const> = math.max(0,-(x//dx)),math.min(320,-((x-page.width*w)//dx))
		local top<const>,bottom<const> = math.max(0,-(y//dy)),math.min(224,-((y-page.height*h)//dy))
		if left<right and top<bottom then
			local u0<const>,u1<const> = (x+left*dx)//w,(x+(right-1)*dx)//w
			local v0<const>,v1<const> = (y+top*dy)//h,(y+(bottom-1)*dy)//h
			if batch.word_count+10>batch.word_capacity then list.submit(batch) end
			page:draw_quad(batch,u0,v0,u1,v0,u0,v1,u1,v1,left,top,right,top,left,bottom,right,bottom,0xffffffff,0)
		end
	end
end

local draw<const> = function(batch,match,tint)
	local s<const>,f<const> = match.score,match.result
	local tick<const> = match.field_clock+match.tick-1
	-- 1f67c: only the displayed digits saturate at 99.
	local us<const>,fr<const> = math.min(s.goals[0],99),math.min(s.goals[1],99)
	if not match.special or match.special.hud then
		if us>=10 then images.panel(batch,hud.score[us//10],48,0,32,48,0,tint) end
		images.panel(batch,hud.score[us%10],us>=10 and 80 or 48,0,32,48,0,tint)
		if fr>=10 then images.panel(batch,hud.score[fr//10],208,0,32,48,0,tint) end
		images.panel(batch,hud.score[fr%10],240,0,32,48,0,tint)
		if not match.shootout then
			images.panel(batch,hud.clock[s.minutes],128,16,16,16,0,tint)
			images.panel(batch,'hud_colon',144,16,16,16,0,tint)
			images.panel(batch,hud.clock[s.seconds//10],160,16,16,16,0,tint)
			images.panel(batch,hud.clock[s.seconds%10],176,16,16,16,0,tint)
		end
	end

	local home<const> = hud.flags[3*match.teams[0].id+s.flag]
	local away<const> = hud.flags[3*match.teams[1].id+s.flag]
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		local x<const> = port*272
		if pad.stage==1 then
			images.captain(batch,port,pad.member,x,16,port)
			images.panel(batch,'hud_select',x,40,48,8,0)
		elseif pad.stage>=2 then
			images.panel(batch,home,x,16,48,16,0)
			images.panel(batch,away,x,32,48,16,0)
			images.panel(batch,hud.cursor[(tick//3)&1],x,16+pad.choice*16,48,16,0)
		elseif not pad.actor or f and (f.scene==finish.offer and f.age>=32 or f.scene==finish.refused)
			and f.paid&(1<<port)==0 then credit_panel(batch,x,match.credits,tick)
		else
			images.captain(batch,port,pad.portrait,x,16,port)
			images.panel(batch,hud.seats[port],x,16,48,32,0)
		end
	end
	images.panel(batch,home,0,0,48,16,0)
	images.panel(batch,away,272,0,48,16,0)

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
			images.panel(batch,portraits.coaches[p.frame],x,y,width,height,side,nil,art.banks[0x100+side+delta])
		end
	end
	if s.caption==1 then
		local final<const> = match.round==7
		images.panel(batch,announcements.rounds[match.round],(final and 0 or 32)+s.slide,96,final and 288 or 256,48,0)
	elseif s.caption~=0 then
		local c<const> = announcements.captions[s.caption]
		images.panel(batch,c.image,c.x+s.slide,c.y,c.w,c.h,0)
	elseif s.last_zoom>=0 and s.zoom>=0 then
		-- 61e/6cc: X scroll is explicitly a publication behind Y. The
		-- line zoom travels with X. 1d236: X=(342-149)*zoom; MAME F3
		-- starts its line fetch ten samples early. Y=(224-128)*zoom.
		local d<const> = s.last_zoom
		goal(batch,183*d-(47<<8),96*s.zoom-(47<<8),256-d)
	elseif (s.command==0x13 or s.command==0x14) and s.age>=3 and s.age<=124 then
		if s.command==0x13 then images.panel(batch,'announce_hat_trick',32+s.slide,96,272,48,0)
		else images.panel(batch,'announce_double_hat_trick',32+s.slide,48,256,144,0) end
	elseif s.large then
		local x<const> = s.slide
		if us>=10 then images.panel(batch,digits[us//10],x,64,64,80,0) end
		images.panel(batch,digits[us%10],x+64,64,64,80,0);images.panel(batch,'score_separator',x+128,64,64,80,0)
		if fr>=10 then
			images.panel(batch,digits[fr//10],x+192,64,64,80,0);images.panel(batch,digits[fr%10],x+256,64,64,80,0)
		else images.panel(batch,digits[fr],x+192,64,64,80,0) end
	end
end
return {draw=draw}
