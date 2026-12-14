local rom<const> = require('bmsx/assets')
local images<const> = require('video/illustrations')
local board<const> = require('content/selection')
local faces<const> = require('content/portraits')
local art<const> = require('video/indexed')
local select<const> = require('game/selection')
local gp0<const> = require('cartlib/gx/gp0')
local data<const>: *u8 = select.world
local movement<const>: *u8 = data+82
local glint<const>: *u8 = data+94
local burst_zoom<const>: *u8 = glint+16
local burst_pose<const>: *u8 = burst_zoom+39

-- 1d216 anchors PF zoom/scroll at the centre of the 320x224 active area.
local frame<const> = function(batch,id,x,y,w,h,unit,flip,clut)
	local left = 160+((x-160)*unit)//256
	if flip==1 then left=left+(-w*unit)//256 end
	images.panel(batch,id,left,112+((y-112)*unit)//256,(w*unit)//256,(h*unit)//256,flip,nil,clut)
end

local count<const> = function(batch,cabinet,y,unit)
	if cabinet.timer<0 then return end
	local n<const> = cabinet.timer>>6
	if n>=10 then frame(batch,board.countdown[1],144,y+176,16,32,unit,0) end
	frame(batch,board.countdown[n%10],160,y+176,16,32,unit,0)
end

local empty<const> = function(batch,cabinet,p,port)
	local x<const> = port*256
	if p.blink>=48 then
		images.panel(batch,rom.image_prompt_credit_addr,x,168,56,8,0)
		images.panel(batch,board.credits[cabinet.credits],x+56,168,8,8,0)
	elseif cabinet.director.current_id~='members' then
		images.panel(batch,rom.image_prompt_just_addr,x+8,152,48,8,0)
		images.panel(batch,rom.image_prompt_a_addr,x-8,160,64,8,0)
		images.panel(batch,rom.image_prompt_minutes_addr,x,168,64,8,0)
	elseif cabinet.credits>0 then
		images.panel(batch,rom.image_prompt_push_addr,x+8,152,56,8,0)
		images.panel(batch,rom.image_prompt_select_addr,x,168,64,8,0)
	else
		images.panel(batch,rom.image_prompt_insert_addr,x+8,152,48,8,0)
		images.panel(batch,rom.image_prompt_coins_addr,x,168,48,8,0)
	end
end

-- Large portraits are on their own playfield; they stay put while PF2
-- scrolls from the row of members to the national flags.
local portraits<const> = function(batch,cabinet,unit,dy)
	for port=0,1 do
		local p<const> = cabinet.ports[port]
		if p.paid then
			local chosen<const> = p.member>=0
			local member<const> = chosen and p.member or p.cursor
			local graphic<const> = (chosen and faces.chosen or faces.preview)[member]
			local clut
			if chosen then
				local kit<const> = (cabinet.director.current_id=='members' or cabinet.director.current_id=='change_board') and 40+member or data[p.cursor]
				art.select_colors(port,member,p.dye,kit)
				clut=art.banks[port==0 and 0x10f or 0x166]
			end
			frame(batch,graphic,320*port,128+dy,64,96,unit,port,clut)
		end
	end
end

local people<const> = function(batch,cabinet,dy,unit)
	frame(batch,rom.image_select_members_addr,64,32+dy,192,16,unit,0)
	for i=0,7 do frame(batch,faces.icons[i],32+32*i,96+dy,32,48,unit,0) end
	if cabinet.director.current_id=='opening' then return end
	for n=0,1 do
		local i<const> = (n+cabinet.tick)&1
		local p<const> = cabinet.ports[i]
		if p.paid then
			local x=48+32*p.cursor
			if p.member<0 and p.dx~=0 and p.wait>0 and p.wait<=6 then
				x=x-p.dx*movement[p.wait-1]
				if p.cursor==0 and p.dx==1 and p.wait>4 then x=x+256
				elseif p.cursor==7 and p.dx==-1 and p.wait>4 then x=x-256 end
			end
			images.panel(batch,board.members[i],x-16,96+dy,32,48,0)
		end
	end
	count(batch,cabinet,dy,unit)
end

local flags<const> = function(batch,cabinet,dy,unit)
	frame(batch,rom.image_select_teams_addr,64,32+dy,192,16,unit,0)
	local a<const>,b<const> = cabinet.ports[0],cabinet.ports[1]
	for i=0,29 do
		local id<const> = data[i]
		local flash=23
		if a.country==id then flash=a.flash end
		if b.country==id then flash=math.min(flash,b.flash) end
		local fade
		if flash~=23 then fade=art.banks[0x17a+(22-flash)//2] end
		frame(batch,board.flags[id],64+32*(i%6),56+24*(i//6)+dy,32,32,unit,0,fade)
	end
	if cabinet.director.current_id=='change_board' then return end
	if cabinet.director.current_id=='exit_zoom' then count(batch,cabinet,dy,unit);return end
	local together<const> = a.paid and b.paid and a.cursor==b.cursor and a.wait==0 and b.wait==0
	for port=0,1 do
		local p<const> = cabinet.ports[port]
		if p.paid then
			local i<const> = p.cursor
			local x,y=80+32*(i%6),68+24*(i//6)+dy
			local moving<const> = p.wait>3 and p.wait<=9 and (p.dx~=0 or p.dy~=0)
			if moving then
				local n<const> = p.wait-4
				x=x-p.dx*movement[n];y=y-p.dy*movement[6+n]
			end
			local cursors<const> = together and board.paired or board.cursors
			images.panel(batch,cursors[port],x-24,y-16,48,32,0)
			if not moving then images.panel(batch,board.names[data[i]],x-8,y,32,8,0) end
		end
	end
	count(batch,cabinet,dy,unit)
end

local draw<const> = function(batch,cabinet)
	local scene<const> = cabinet.director.current_id
	local exit<const> = scene=='exit_zoom'
	if exit and cabinet.age>=76 then batch:rect(0,0,320,224,0xffe4e4e4);return end
	images.background(batch,cabinet.tick)
	if scene=='opening' then
		local zoom<const> = 0xfc02-math.min(63,cabinet.age)*0x3fe
		people(batch,cabinet,0,65536//(256-(zoom>>8)))
		return
	end
	-- 1b8ea: PF0/2/3 grow until the word carries; only the independent
	-- background remains during the final palette steps.
	local unit=256
	if exit and cabinet.age<64 then unit=65536//(256-((0x80+cabinet.age*0x3fe)>>8)) end
	local shift<const> = cabinet.scroll//65536
	if not exit or cabinet.age<64 then
		portraits(batch,cabinet,unit,exit and (cabinet.age*24)//64 or 0)
		if shift<224 then people(batch,cabinet,-shift,unit)
		elseif shift>288 then flags(batch,cabinet,512-shift,unit) end
	end
	for port=0,1 do
		local p<const> = cabinet.ports[port]
		if not exit then
			if not p.paid then empty(batch,cabinet,p,port)
			elseif scene~='change_board' then images.panel(batch,board.seats[port],16+256*port,208,32,16,0) end
		end
		local s<const> = cabinet.sparks[port]
		local t<const> = cabinet.tick-s.born
		if t<31 and not exit then
			local step<const> = t<16 and 15-t or t-15
			local radius<const> = 16-step
			local y<const> = s.y-(scene=='change_board' and shift or 0)
			images.panel(batch,board.sparks[glint[step]],s.x-radius,y-radius,radius*2,radius*2,0)
		end
		if p.sequence>=0 and (scene=='members' or scene=='change_board') then
			for i=0,1 do
				local b<const> = p.bursts[i];local left<const> = b.until_tick-cabinet.tick-1
				if left>=0 then
					local zoom<const> = 256-burst_zoom[left]
					local lo<const>,size<const> = -zoom//16,zoom//16-(-zoom//16)
					images.panel(batch,board.sparks[burst_pose[left]],b.x+lo,b.y-shift+lo,size,size,0)
				end
			end
		end
	end
	if exit and cabinet.age>1 then
		-- 1b87e / 4582 lighten RGB channels by six every second tick,
		-- saturating at DAC e4, not ff. Add with headroom, then remove it.
		local delta<const> = math.min(31,((6*(cabinet.age//2))>>3)+3)*8
		if batch.word_count+8>batch.word_capacity then art.submit(batch) end
		batch:mode(gp0.draw_mode_blend_add)
		batch:semitransparent_rect(0,0,320,224,delta*0x010101)
		batch:mode(gp0.draw_mode_blend_subtract)
		batch:semitransparent_rect(0,0,320,224,0x181818)
	end
end
return {draw=draw}
