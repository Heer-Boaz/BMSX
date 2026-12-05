local rom<const> = require('cartlib/rom_dir')
local vram<const> = require('cartlib/gx/vram')
local s16<const> = require('game/words').signed16
local gp0<const> = require('cartlib/gx/gp0')
local upload<const> = require('cartlib/gx/upload').packed16
local list<const> = require('cartlib/gx/command_list')

struct ic_pose
	left: u16
	top: u16
	first: u16
	count: u16
	bank: u8
	flips: u8
	reserved: u16
end
struct ic_cell
	x: u8
	y: u8
	tile: u16
end

local directory,cells,pens,grass_bank
local field_modes<const>,tile_modes<const>,tile_origins<const>,banks<const> = {},{},{},{}
bss tile_tags: word[1024]
bss queued_tile: word[1024]
local generation=1

local init<const> = function()
	local grass=rom.resource('ic_pitch').addr
	local clut<const> = vram.allocate(256,1,16,1)
	upload(grass,clut.x,clut.y,256,1)
	grass_bank=gp0.uv_clut(0,0,clut.x,clut.y)
	grass=grass+512
	for i=0,9 do
		local page<const> = vram.allocate(128,256,128,256)
		field_modes[i]=gp0.palette8_draw_mode(page.x,0,page.y,0)
		upload(grass,page.x,page.y,128,256)
		grass=grass+65536
	end
	local atlas<const> = rom.resource('ic_players').addr
	local header<const>: *word = atlas
	directory=atlas+12
	cells=directory+header[1]*sizeof(ic_pose)
	pens=cells+header[2]
	for i=0,3 do
		local page<const> = vram.allocate(128,256,128,256)
		tile_modes[i]=gp0.palette8_draw_mode(page.x,0,page.y,0)
		tile_origins[i]=gp0.pair16(page.x,page.y)
	end
	local kits<const> = rom.resource('ic_cluts')
	local rows<const> = kits.len//132
	local cluts<const> = vram.allocate(64,rows,16,1)
	local p=kits.addr
	for row=0,rows-1 do
		local index<const>: *word = p
		banks[*index]=gp0.uv_clut(0,0,cluts.x,cluts.y+row)
		upload(p+4,cluts.x,cluts.y+row,64,1)
		p=p+132
	end
end

local quad<const> = function(batch,x0,x1,y0,x2,x3,y1,u0,u1,v0,v1,clut,mode)
	if batch.word_count+9>batch.word_capacity then list.submit(batch);generation=generation+1 end
	local p<const>: *word = batch.words+batch.word_count*4
	p[0]=gp0.draw_raw_textured_quad | 0x808080
	p[1]=(x0&65535)|(y0<<16);p[2]=clut|gp0.uv(u0,v0)
	p[3]=(x1&65535)|(y0<<16);p[4]=gp0.uv_texpage(u1,v0,mode)
	p[5]=(x2&65535)|(y1<<16);p[6]=gp0.uv(u0,v1)
	p[7]=(x3&65535)|(y1<<16);p[8]=gp0.uv(u1,v1)
	batch.word_count=batch.word_count+9
end

local ground<const> = function(batch,page,x0,x1,y0,x2,x3,y1,u0,u1,v0,v1)
	quad(batch,x0,x1,y0,x2,x3,y1,u0,u1,v0,v1,grass_bank,field_modes[page])
end

local draw<const> = function(batch,graphic,kit,x,y,unit,height,mirror)
	local poses<const>: *ic_pose = directory
	local pose<const>: *ic_pose = &poses[graphic]
	local parts<const>: *ic_cell = cells
	local left<const>,top<const> = s16(pose->left),s16(pose->top)
	local clut<const> = banks[(pose->bank+kit*2)&255]
	for n=pose->first,pose->first+pose->count-1 do
		local cell<const>: *ic_cell = &parts[n]
		local dx,dy<const> = left+(cell->x<<4),top+(cell->y<<4)
		if mirror then dx=-dx-16 end
		local x0<const>,x1<const> = x+(dx*unit)//256,x+((dx+16)*unit)//256
		local y0<const>,y1<const> = y+(dy*height)//256,y+((dy+16)*height)//256
		if x1>0 and x0<320 and y1>0 and y0<224 then
			local tile<const> = cell->tile
			local slot<const> = tile&1023
			local page<const> = slot>>8
			local u<const>,v<const> = (slot&15)<<4,slot&240
			if tile_tags[slot]~=tile+1 then
				-- A draw still in the CPU packet buffer must reach GP0 before
				-- the FIFO upload that overwrites its tile. No framebuffer copy.
				if queued_tile[slot]==generation then list.submit(batch);generation=generation+1 end
				local origin<const> = tile_origins[page]
				upload(pens+tile*256,(origin&65535)+(u>>1),(origin>>16)+v,8,16)
				tile_tags[slot]=tile+1
			end
			local u0,u1,v0,v1=u,u+15,v,v+15
			if (pose->flips&1~=0)~=(not not mirror) then u0,u1=u1,u0 end
			if pose->flips&2~=0 then v0,v1=v1,v0 end
			quad(batch,x0,x1,y0,x0,x1,y1,u0,u1,v0,v1,clut,tile_modes[page])
			queued_tile[slot]=generation
		end
	end
end
local submitted<const> = function(batch)
	list.submit_fenced(batch)
	generation=generation+1
end
return {init=init,ground=ground,draw=draw,submit=submitted}
