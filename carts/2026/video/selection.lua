local images<const> = require('video/illustrations')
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
local plane<const> = function(batch,id,bank,x,y,unit,mirror)
	art.draw(batch,id,bank,160+((x-160)*unit)//256,112+((y-112)*unit)//256,unit,unit,mirror)
end

local count<const> = function(batch,cabinet,y,unit)
	if cabinet.timer<0 then return end
	local n<const> = cabinet.timer>>6
	if n>=10 then plane(batch,0x1b81,0,144,y+176,unit) end
	plane(batch,0x1b80+n%10,0,160,y+176,unit)
end

local empty<const> = function(batch,cabinet,p,port)
	local x<const> = port*256
	if p.blink>=48 then
		art.draw(batch,0x1cd9,0,x,168,256,256)
		art.draw(batch,0x1cda+cabinet.credits,0,x+56,168,256,256)
	elseif cabinet.stage~=select.members then
		art.draw(batch,0x1cd6,0,x+8,152,256,256);art.draw(batch,0x1cd7,0,x-8,160,256,256)
		art.draw(batch,0x1cd8,0,x,168,256,256)
	elseif cabinet.credits>0 then
		art.draw(batch,0x1cd4,0,x+8,152,256,256);art.draw(batch,0x1cd5,0,x,168,256,256)
	else
		art.draw(batch,0x1cd2,0,x+8,152,256,256);art.draw(batch,0x1cd3,0,x,168,256,256)
	end
end

local frame<const> = function(batch,id,x,y,w,h,unit,flip,clut)
	local left = 160+((x-160)*unit)//256
	if flip==1 then left=left+(-w*unit)//256 end
	images.panel(batch,id,left,112+((y-112)*unit)//256,(w*unit)//256,(h*unit)//256,flip,clut)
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
				local kit<const> = cabinet.stage<select.countries and 40+member or data[p.cursor]
				art.select_colors(port,member,p.dye,kit)
				clut=art.banks[port==0 and 0x10f or 0x166]
			end
			frame(batch,graphic,320*port,128+dy,64,96,unit,port,clut)
		end
	end
end

local people<const> = function(batch,cabinet,dy,unit)
	frame(batch,'select_members',64,32+dy,192,16,unit,0)
	for i=0,7 do frame(batch,faces.icons[i],32+32*i,96+dy,32,48,unit,0) end
	if cabinet.stage==select.opening then return end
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
			art.draw(batch,4+i,0,x,120+dy,256,256)
		end
	end
	count(batch,cabinet,dy,unit)
end

local flags<const> = function(batch,cabinet,dy,unit)
	frame(batch,'select_teams',64,32+dy,192,16,unit,0)
	local a<const>,b<const> = cabinet.ports[0],cabinet.ports[1]
	for i=0,29 do
		local id<const> = data[i]
		local flash=23
		if a.country==id then flash=a.flash end
		if b.country==id then flash=math.min(flash,b.flash) end
		local offset<const> = flash==23 and 0 or 0x17a-0x106+(22-flash)//2
		plane(batch,0x1b10+id,offset,64+32*(i%6),56+24*(i//6)+dy,unit)
	end
	if cabinet.stage==select.scroll then return end
	if cabinet.stage==select.exit_zoom then count(batch,cabinet,dy,unit);return end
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
			-- 1cc82 combines both borders if both stations occupy one flag.
			local graphic<const> = together and (port==0 and 9 or 14) or (port==0 and 6 or 9)
			art.draw(batch,graphic,0,x,y,256,256)
			if not moving then art.draw(batch,0x1b50+data[i],0,x-8,y,256,256) end
		end
	end
	count(batch,cabinet,dy,unit)
end

local draw<const> = function(batch,cabinet)
	local exit<const> = cabinet.stage==select.exit_zoom
	if exit and cabinet.age>=76 then batch:rect(0,0,320,224,0xffe4e4e4);return end
	images.background(batch,cabinet.tick)
	if cabinet.stage==select.opening then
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
			elseif cabinet.stage~=select.scroll then art.draw(batch,0x1cd0+port,0,16+256*port,208,256,256) end
		end
		local s<const> = cabinet.sparks[port]
		local t<const> = cabinet.tick-s.born
		if t<31 and not exit then
			local step<const> = t<16 and 15-t or t-15
			local scale<const> = 256-step*16
			art.draw(batch,0x27+glint[step],0,s.x,s.y-(cabinet.stage==select.scroll and shift or 0),scale,scale)
		end
		if p.sequence>=0 and cabinet.stage<=select.scroll then
			for i=0,1 do
				local b<const> = p.bursts[i];local left<const> = b.until_tick-cabinet.tick-1
				if left>=0 then
					local zoom<const> = 256-burst_zoom[left]
					art.draw(batch,0x27+burst_pose[left],0,b.x,b.y-shift,zoom,zoom)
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
