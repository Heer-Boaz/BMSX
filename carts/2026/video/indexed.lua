local rom<const> = require('cartlib/rom_dir')
local vram<const> = require('cartlib/gx/vram')
local s16<const> = require('game/words').signed16
local gp0<const> = require('cartlib/gx/gp0')
local upload<const> = require('cartlib/gx/upload').packed16
local list<const> = require('cartlib/gx/command_list')
local player_info<const> = require('video/player_info')

struct ic_pose
	left: u16
	top: u16
	first: word
	count: u16
	material: u16
end
struct ic_hud
	uv: u16
	bank: u16
	size: word
end
local goal<const> = rom.resource('ic_goal')
local glyphs<const>: *ic_hud = goal.addr
struct ic_cell
	x: u8
	y: u8
	tile: u16
end

struct ic_color_patch
	row: u16
	x: u16
	count: u16
	source: u16
	offset: word
end
local flags<const> = rom.resource('ic_flags').addr
local colors<const> = rom.resource('ic_colors').addr
local patch_count<const>: *word = colors
local patches<const>: *ic_color_patch = colors+4
local directory,cells,pens,grass_bank,grass_clut,hud_mode,active_pitch,hud,cluts
local sources<const> = {}
local previous<const> = {[0]=-1,-1,-1,-1,-1,-1}
local face_poses<const> = rom.resource('ic_faces').addr
local shown_pose<const> = {[0]=-1,-1}
local chroma_row,chroma_phase
local cycles<const> = rom.resource('ic_chroma').addr
local field_pages<const> = {}
local field_modes<const>,tile_modes<const>,tile_origins<const>,banks<const> = {},{},{},{}
bss tile_tags: word[1024]
bss queued_tile: word[1024]
local generation=0

-- e6aa's line coefficients keep 5/8 of the playfield intensity.
-- GP0 modulates the sampled texture directly: no framebuffer copy, second
-- palette set or full-screen alpha pass. FIX and the unshaded PF use raw texels.
local quad_color,rect_color,cell_color
local lighting<const> = function(level)
	local ink<const> = level==128 and 0x01808080 or level*0x010101
	quad_color=gp0.draw_textured_quad|ink
	rect_color=gp0.draw_textured_rectangle|ink
	cell_color=(gp0.draw_raw_textured_rectangle_16x16&~0x01000000)|ink
end

local init<const> = function()
	local clut<const> = vram.allocate(256,1,16,1)
	grass_clut=clut
	grass_bank=gp0.uv_clut(0,0,clut.x,clut.y)
	for i=0,9 do
		local page<const> = vram.allocate(128,256,128,256)
		field_modes[i]=gp0.palette8_draw_mode(page.x,0,page.y,0)
		field_pages[i]=page
	end
	hud=vram.allocate(128,256,128,256)
	hud_mode=gp0.palette8_draw_mode(hud.x,0,hud.y,0)
	upload(goal.addr+goal.len-65536,hud.x,hud.y,128,256)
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
	cluts=vram.allocate(64,rows,16,1)
	local p=kits.addr
	for row=0,rows-1 do
		local index<const>: *word = p
		if *index==0x8a then chroma_row=cluts.y+row;chroma_phase=0 end
		banks[*index]=gp0.uv_clut(0,0,cluts.x,cluts.y+row)
		upload(p+4,cluts.x,cluts.y+row,64,1)
		p=p+132
	end
	player_info.init(hud_mode,banks[0x10b],banks[0x14a])
end

-- Only replace the CLUT segments and the three resident HUD flags owned
-- by the changed team. All other sprite/PF rows survive field entry.
local cycle<const> = function(phase)
	if chroma_phase==phase then return end
	upload(cycles+64*phase,cluts.x,chroma_row,32,1);chroma_phase=phase
end

-- Countries and member colours are independent CLUT sources. The ROM
-- contains each strip once; changing hair does not reupload team fabric.
local apply_colors<const> = function(mask)
	local n<const> = *patch_count
	local data<const> = colors+4+n*sizeof(ic_color_patch)
	for i=0,n-1 do
		local p<const>: *ic_color_patch = &patches[i]
		local id<const> = sources[p->source]
		if mask&(1<<p->source)~=0 and id~=previous[p->source] then
			upload(data+p->offset+2*((p->count+1)&~1)*id,cluts.x+p->x,cluts.y+p->row,p->count,1)
		end
	end
	for i=0,5 do if mask&(1<<i)~=0 then previous[i]=sources[i] end end
end

-- Member/country preview writes the same face and fabric CLUTs used on
-- the pitch. It does not own the active field flags or a second set of kits.
local select_colors<const> = function(port,member,dye,kit)
	if sources[2+port]==member*2+dye and sources[4+port]==kit then return end
	sources[2+port]=member*2+dye;sources[4+port]=kit
	apply_colors(20<<port)
end

local bind_teams<const> = function(match)
	sources[0],sources[1]=match.teams[0].id,match.teams[1].id
	for port=0,1 do
		local p<const> = match.cup.pads[port]
		if p.side<0 then sources[2+port]=16+p.member;sources[4+port]=40+p.member
		else sources[2+port]=2*p.member+p.dye;sources[4+port]=match.teams[p.side].id end
	end
	for side=0,1 do
		if sources[side]~=previous[side] then upload(flags+2304*sources[side],hud.x+32,hud.y+160+16*side,72,16) end
	end
	apply_colors(63)
end

-- 6c12 selects the tile-strip descriptor. A pitch change replaces the
-- indexed VRAM pages; both pitches never need to be resident together.
local active_shade
local select_pitch<const> = function(pk,shade)
	if active_pitch==pk and active_shade==shade then return grass_bank,quad_color end
	local src=rom.resource(pk and 'ic_pk_pitch' or 'ic_pitch').addr
	upload(src+512*shade,grass_clut.x,grass_clut.y,256,1);active_shade=shade
	if active_pitch==pk then return grass_bank,quad_color end
	active_pitch=pk;src=src+(pk and 512 or 2048)
	for i=0,(pk and 5 or 9) do
		local page<const> = field_pages[i]
		upload(src,page.x,page.y,128,256);src=src+65536
	end
	return grass_bank,quad_color
end

local quad<const> = function(batch,x0,x1,y0,x2,x3,y1,u0,u1,v0,v1,clut,mode)
	if batch.word_count+10>batch.word_capacity then list.submit(batch);generation=generation+1 end
	batch:mode(mode)
	local p<const>: *word = batch.words+batch.word_count*4
	p[0]=quad_color
	p[1]=(x0&65535)|(y0<<16);p[2]=clut|gp0.uv(u0,v0)
	p[3]=(x1&65535)|(y0<<16);p[4]=gp0.uv_texpage(u1,v0,mode)
	p[5]=(x2&65535)|(y1<<16);p[6]=gp0.uv(u0,v1)
	p[7]=(x3&65535)|(y1<<16);p[8]=gp0.uv(u1,v1)
	batch.word_count=batch.word_count+9
end

-- 1cf6c: a two-row ROM ribbon with a separate zoom, blend coefficient and
-- scroll on each scanline. It borrows two texture pages until the field loads.
struct ic_start_line
	step: u16
	offset: u16
	bank: u16
end
local start_strip<const> = rom.resource('ic_start').addr
local start_lines<const>: *ic_start_line = start_strip+16384
local start_background<const> = function(batch,tick)
	if active_pitch~=2 then
		active_pitch=2
		for i=0,1 do
			local page<const> = field_pages[i]
			upload(start_strip+i*8192,page.x,page.y,128,32)
		end
	end
	for y=0,223 do
		local line<const>: *ic_start_line = &start_lines[y]
		local v<const> = y-32-tick
		local u=((63+tick+((v//32)%6)*64)<<8)+line->offset
		local step<const>,ink<const> = line->step,banks[line->bank]
		local x=0
		while x<320 do
			local col<const> = u&65535
			local count<const> = math.min(320-x,-((col-65536)//step))
			quad(batch,x,x+count,y,x,x+count,y+1,col>>8,(col+(count-1)*step)>>8,v&31,v&31,
				ink,field_modes[(u>>16)&1])
			u=u+count*step;x=x+count
		end
	end
end

-- 1dbee and 1dc36: one 1:1 rectangle reads a complete live HUD glyph.
local hud_glyph<const> = function(batch,id,x,y,flip)
	local glyph<const>: *ic_hud = &glyphs[id]
	if batch.word_count+5>batch.word_capacity then list.submit(batch);generation=generation+1 end
	local uv,mode=glyph->uv,hud_mode
	if flip then uv=uv+(glyph->size&65535)-1;mode=mode|gp0.draw_mode_texture_rectangle_x_flip end
	batch:mode(mode)
	local p<const>: *word = batch.words+batch.word_count*4
	p[0]=rect_color;p[1]=gp0.pair16(x,y)
	p[2]=banks[glyph->bank]|uv;p[3]=glyph->size
	batch.word_count=batch.word_count+4
end

-- 1e7de selects normal or X-flipped pen order by cabinet station.
local face<const> = function(batch,port,pose,x,y)
	if shown_pose[port]~=pose then
		upload(face_poses+1536*pose,hud.x+24*port,hud.y+192,24,32);shown_pose[port]=pose
	end
	hud_glyph(batch,27+port,x,y,port==1)
end

-- PF0 zoom: geometry stays inside the visible raster even at 128x.
-- sx/sy are the source pixel (Q8) at screen origin; step is source
-- pixels per output pixel, not the sprite unit used below.
local banner<const> = function(batch,sx,sy,step)
	local x0<const>,y0<const> = math.max(0,-(sx//step)),math.max(0,-(sy//step))
	local x1<const>,y1<const> = math.min(320,-((sx-(240<<8))//step)),math.min(224,-((sy-(96<<8))//step))
	if x1<=x0 or y1<=y0 then return end
	quad(batch,x0,x1,y0,x0,x1,y1,(sx+x0*step)>>8,(sx+(x1-1)*step)>>8,
		(sy+y0*step)>>8,(sy+(y1-1)*step)>>8,banks[0x102],hud_mode)
end

local draw<const> = function(batch,graphic,palette_offset,x,y,unit,height,mirror)
	local poses<const>: *ic_pose = directory
	local pose<const>: *ic_pose = &poses[graphic]
	local parts<const>: *ic_cell = cells
	local left<const>,top<const> = s16(pose->left),s16(pose->top)
	local material<const> = pose->material
	local clut<const> = banks[(material&0x3fff)+palette_offset]
	local flip_x<const> = (material&0x4000~=0)~=(not not mirror)
	local flip_y<const> = material&0x8000~=0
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
			if flip_x then u0,u1=u1,u0 end
			if flip_y then v0,v1=v1,v0 end
			if unit==256 and height==256 then
				-- Unscaled F3 cells are exactly one texel per pixel.
				if batch.word_count+4>batch.word_capacity then list.submit(batch);generation=generation+1 end
				local mode=tile_modes[page]
				if u0>u1 then mode=mode|gp0.draw_mode_texture_rectangle_x_flip end
				if v0>v1 then mode=mode|gp0.draw_mode_texture_rectangle_y_flip end
				batch:mode(mode)
				local p<const>: *word = batch.words+batch.word_count*4
				p[0]=cell_color
				p[1]=gp0.pair16(x0,y0);p[2]=clut|gp0.uv(u0,v0)
				batch.word_count=batch.word_count+3
			elseif unit>256 or height>256 then
				local l<const>,r<const> = math.max(0,x0),math.min(320,x1)
				local t<const>,b<const> = math.max(0,y0),math.min(224,y1)
				local du<const>,dv<const> = u1<u0 and -1 or 1,v1<v0 and -1 or 1
				quad(batch,l,r,t,l,r,b,u0+du*((l-x0)*16//(x1-x0)),u0+du*((r-1-x0)*16//(x1-x0)),
					v0+dv*((t-y0)*16//(y1-y0)),v0+dv*((b-1-y0)*16//(y1-y0)),clut,tile_modes[page])
			else quad(batch,x0,x1,y0,x0,x1,y1,u0,u1,v0,v1,clut,tile_modes[page]) end
			queued_tile[slot]=generation
		end
	end
end
-- The previous page has been fenced by world.render. Tiles referenced
-- by that batch may now be replaced without flushing this page.
local begin_frame<const> = function()
	generation=generation+1
end
local submitted<const> = function(batch)
	list.submit_fenced(batch)
	generation=generation+1
end
return {init=init,begin_frame=begin_frame,banks=banks,cycle=cycle,select_colors=select_colors,bind_teams=bind_teams,start_background=start_background,select_pitch=select_pitch,lighting=lighting,field_modes=field_modes,quad=quad,hud=hud_glyph,face=face,banner=banner,draw=draw,submit=submitted}
