local rom<const> = require('bmsx/assets')
local images<const> = require('video/illustrations')
local board<const> = require('content/selection')
local finish<const> = require('game/full_time')
local figures<const> = {
	{image=rom.image_result_player_1_addr,x=32,w=208,h=208},
	{image=rom.image_result_player_2_addr,x=40,w=240,h=224},
	{image=rom.image_result_player_3_addr,x=56,w=208,h=224},
	{image=rom.image_result_player_4_addr,x=88,w=144,h=224},
}
local seats<const> = {[0]=rom.image_result_seat_1_addr,rom.image_result_seat_2_addr}
local stats<const> = {
	[0]=rom.image_result_stat_0_addr, rom.image_result_stat_1_addr, rom.image_result_stat_2_addr,
	rom.image_result_stat_3_addr, rom.image_result_stat_4_addr, rom.image_result_stat_5_addr,
	rom.image_result_stat_6_addr, rom.image_result_stat_7_addr, rom.image_result_stat_8_addr,
	rom.image_result_stat_9_addr,
}
local totals<const> = {
	[0]=rom.image_result_total_0_addr, rom.image_result_total_1_addr, rom.image_result_total_2_addr,
	rom.image_result_total_3_addr, rom.image_result_total_4_addr, rom.image_result_total_5_addr,
	rom.image_result_total_6_addr, rom.image_result_total_7_addr, rom.image_result_total_8_addr,
	rom.image_result_total_9_addr,
}
rodata slot_x: u16[] = {160,112,64,32,32,32,64,112,160,208,256,288,288,288,256,208}
rodata slot_y: u16[] = {213,213,197,165,133,101,69,53,53,53,69,101,133,165,197,213}
-- 20444: the FIX name is anchored to its flag, on the line under
-- the marker. 20502 draws the P1 border independently of PF scrolling.
local opponent<const> = function(batch,f,round)
	if f.age<3 then return end
	local offset<const> = f.scroll_x//65536-48
	for i=0,15 do
		images.panel(batch,board.flags[f.deck[i]],304-slot_x[i]+offset,228-slot_y[i],32,32,0)
	end
	images.panel(batch,rom.image_opponent_title_addr,80+offset,95,176,16,0)
	images.panel(batch,board.rounds[round+1],144+offset,63,32,16,0)
	if f.stage>0 then
		local x<const>,y<const> = 320-slot_x[f.cursor],240-slot_y[f.cursor]
		if f.stage<5 then
			images.panel(batch,board.cursors[0],296-slot_x[f.marker],224-slot_y[f.marker],48,32,0)
			images.panel(batch,board.names[f.deck[f.cursor]],x-8,y-3,32,8,0)
		end
		local sec<const> = f.timer==0 and 0 or (f.timer-1)//64
		if sec>=10 then images.panel(batch,board.countdown[1],144+offset,127,16,32,0) end
		images.panel(batch,board.countdown[sec%10],160+offset,127,16,32,0)
	end
end

local draw<const> = function(batch,match)
	local f<const>,s<const>,round<const> = match.result,match.score,match.round
	local result<const> = f.scene==finish.qualified
	local reveal<const> = f.reveal
	if reveal>0 then
		images.panel(batch,(round==1 or round==5) and rom.image_result_opening_addr or rom.image_result_round_addr,0,0,320,224,0,nil,nil,reveal)
	end
	local figure<const> = figures[(round-1)%4+1]
	images.panel(batch,figure.image,figure.x-f.player_x//65536,0,figure.w,figure.h,0)
	if f.scene==finish.opponent_select then opponent(batch,f,round)
	elseif f.scene==finish.champion then
		images.panel(batch,rom.image_announce_champion_addr,f.caption_x,16,256,192,0)
	elseif result then
		for i=1,#f.panels do
			local panel<const> = f.panels[i]
			if panel.visible then
				local p<const> = panel.pad
				local x<const>,y<const> = 321-panel.scroll//64,64*i
				-- 20026 tests the row (bits 4/5 of 1dc80), not the
				-- controller number. 1d3ba reverses the three PF cells.
				if panel.face_on then
					images.captain(batch,p.port,p.portrait,x+16,y,i==2 and 1 or 0)
				end
				if panel.x>=0x1000 then -- 1fd98: thresholds in the task's 10.6 scroll
					images.panel(batch,rom.image_result_stats_addr,x+64,y,48,32,0)
					images.panel(batch,stats[math.min(9,p.goals)],x+112,y,16,16,0)
					images.panel(batch,stats[math.min(9,p.fouls)],x+112,y+16,16,16,0)
				end
				if panel.x>=0x2400 then
					images.panel(batch,rom.image_result_total_addr,x+144,y,96,32,0)
					if p.total>=10 then images.panel(batch,totals[p.total//10],x+224,y,16,32,0) end
					images.panel(batch,totals[p.total%10],x+240,y,16,32,0)
				end
				images.panel(batch,seats[p.port],336-panel.x//64,y+16,48,16,0)
			end
		end
	end
end
return {draw=draw}
