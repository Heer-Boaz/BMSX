local images<const> = require('video/illustrations')
local board<const> = require('content/selection')
local finish<const> = require('game/full_time')
local art<const> = require('video/indexed')
-- 1fb56 replaces two eight-line bands per PF rectangle. The released
-- pitch is still underneath the first bands; there is no framebuffer dump.
rodata player_first: u8[] = {0x18,0x1e,0x21,0x24}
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
	images.panel(batch,'opponent_title',80+offset,95,176,16,0)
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
	local reveal<const> = result and math.min(224,16*((f.age-39)//2+1)) or 224
	if reveal>0 then
		images.panel(batch,(round==1 or round==5) and 'result_opening' or 'result_round',0,0,320,224,0,nil,reveal)
	end
	if not result or f.age>=84 then
		local x<const> = 240-f.player_x//65536
		local first<const> = player_first[(round-1)&3]
		for i=first,first+(first==0x18 and 5 or 2) do art.draw(batch,i,0,x,208,256,256) end
	end
	if f.scene==finish.opponent_select then opponent(batch,f,round)
	elseif f.scene==finish.champion and f.age>=129 then
		local dx<const> = math.max(0,320-(f.age-129)*8)
		art.draw(batch,0x1b46,0,32+dx,16,256,256)
		art.draw(batch,0x1b47,0,80+dx,64,256,256)
		art.draw(batch,0x1b48,0,112+dx,112,256,256)
		art.draw(batch,0x1b49,0,160+dx,160,256,256)
	elseif result then
		for i=1,#f.panels do
			local t<const> = f.age-10*(i-1)
			if t>=83 and t<=348 then
				local panel<const> = f.panels[i]
				local p<const> = panel.pad
				local x<const>,y<const> = 321-panel.scroll//64,64*i
				-- 20026 tests the row (bits 4/5 of 1dc80), not the
				-- controller number. 1d3ba reverses the three PF cells.
				if panel.face_on then
					images.captain(batch,p.port,p.portrait,x+16,y,i==2 and 1 or 0)
				end
				if panel.x>=0x1000 then -- 1fd98: thresholds in the task's 10.6 scroll
					art.draw(batch,0x1a0e,0,x+64,y,256,256)
					art.draw(batch,0x1a10+math.min(9,p.goals),0,x+112,y,256,256)
					art.draw(batch,0x1a10+math.min(9,p.fouls),0,x+112,y+16,256,256)
				end
				if panel.x>=0x2400 then
					art.draw(batch,0x1a0f,0,x+144,y,256,256)
					if p.total>=10 then art.draw(batch,0x1a20+p.total//10,0,x+224,y,256,256) end
					art.draw(batch,0x1a20+p.total%10,0,x+240,y,256,256)
				end
				art.draw(batch,0x11+p.port,0,384-panel.x//64,y+32,256,256)
			end
		end
	end
end
return {draw=draw}
