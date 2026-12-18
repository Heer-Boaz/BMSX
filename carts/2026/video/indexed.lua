local rom<const> = require('bmsx/assets')
local atlas<const> = require('cartlib/gx/atlas')
local vram<const> = require('cartlib/gx/vram')
local gp0<const> = require('cartlib/gx/gp0')
local upload<const> = require('cartlib/gx/upload').packed16
local list<const> = require('cartlib/gx/command_list')

struct ic_color_patch
	row: u16
	x: u16
	count: u16
	source: u16
	offset: word
end
local colors<const> = rom.bin_ic_colors_addr
local patch_count<const>: *word = colors
local patches<const>: *ic_color_patch = colors+4
struct ic_pose
	offset: word
	left: word
	top: word
	width: u16
	height: u16
	bank: u16
	flip: u16
end
local sheet<const>: *word = rom.bin_ic_players_addr
local poses<const>: *ic_pose = rom.bin_ic_players_addr+12
local pixels<const> = rom.bin_ic_players_addr+12+sheet[2]
local surface,surface_offset,mode_left,mode_right
local cluts
local banks<const> = {}
local sources<const> = {}
local previous<const> = {[0]=-1,-1,-1,-1,-1,-1}
local chroma_row,chroma_phase
local cycles<const> = rom.bin_ic_chroma_addr
-- e6aa's line coefficients keep 5/8 of the playfield intensity.
-- GP0 modulates the sampled texture directly: no framebuffer copy, second
-- palette set or full-screen alpha pass. FIX and the unshaded PF use raw texels.
local indexed<const> = {}
local quad_color,rect_color
function indexed.lighting(level)
	local ink<const> = level==128 and 0x01808080 or level*0x010101
	indexed.triangle_color=gp0.draw_textured_triangle|ink
	quad_color=gp0.draw_textured_quad|ink
	rect_color=gp0.draw_textured_rectangle|ink
end

function indexed.init()
	-- One transfer surface for the largest complete pose. No permanent
	-- residency for the rest of the animation or the other teams.
	surface_offset=nil
	surface=atlas.allocate(sheet[0],sheet[1],128,256)
	mode_left=gp0.palette8_draw_mode(surface.x,0,surface.y,0)
	mode_right=gp0.palette8_draw_mode(surface.x,256,surface.y,0)
	local rows<const> = rom.bin_ic_cluts_len//132
	cluts=vram.allocate(64,rows,16,1)
	local p=rom.bin_ic_cluts_addr
	for row=0,rows-1 do
		local index<const>: *word = p
		if *index==0x8a then chroma_row=cluts.y+row;chroma_phase=0 end
		banks[*index]=gp0.uv_clut(0,0,cluts.x,cluts.y+row)
		upload(p+4,cluts.x,cluts.y+row,64,1)
		p=p+132
	end
end

function indexed.cycle(phase)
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
-- the pitch without creating a second set of kits.
function indexed.select_colors(port,member,dye,kit)
	-- Keep the preview inks on confirmation. Only the duplicate captain
	-- uses the alternate face strip; the shirt changes independently.
	local face<const> = dye==0 and 16+member or 2*member+dye
	if sources[2+port]==face and sources[4+port]==kit then return end
	sources[2+port]=face;sources[4+port]=kit
	apply_colors(20<<port)
end

function indexed.bind_teams(match)
	sources[0],sources[1]=match.teams[0].id,match.teams[1].id
	for port=0,1 do
		local p<const> = match.cup.pads[port]
		if p.side<0 then sources[2+port]=16+p.member;sources[4+port]=40+p.member
		else sources[2+port]=2*p.member+p.dye;sources[4+port]=match.teams[p.side].id end
	end
	apply_colors(63)
end

function indexed.quad(batch,x0,x1,y0,x2,x3,y1,u0,u1,v0,v1,clut,mode)
	if batch.word_count+10>batch.word_capacity then list.submit(batch) end
	gp0.polygon_mode(batch,mode)
	local p<const>: *word = batch.words+batch.word_count*4
	p[0]=quad_color
	p[1]=(x0&65535)|(y0<<16);p[2]=clut|gp0.uv(u0,v0)
	p[3]=(x1&65535)|(y0<<16);p[4]=gp0.uv_texpage(u1,v0,mode)
	p[5]=(x2&65535)|(y1<<16);p[6]=gp0.uv(u0,v1)
	p[7]=(x3&65535)|(y1<<16);p[8]=gp0.uv(u1,v1)
	batch.word_count=batch.word_count+9
end

-- GP0 consumes uploads and draws in FIFO order. Submit the last user
-- before reusing its surface. Mirrored frames share the same pixels.
local upload_pose<const> = function(batch,offset,w,h)
	list.submit(batch)
	upload(pixels+offset,surface.x,surface.y,((w+3)>>2)<<1,h)
	surface_offset=offset
end

-- Single-page PF rectangles use inverse raster steps, not sprite zoom.
function indexed.draw_plane(batch,graphic,x,y,dx,dy)
	local frame<const>: *ic_pose = &poses[graphic]
	local w<const>,h<const> = frame.width,frame.height
	x=x-frame.left*256
	y=y-frame.top*256
	if x>=w*256 or x+319*dx<0 or y>=h*256 or y+223*dy<0 then return end
	local l<const>,r<const>,u0,u1=gp0.texture_axis(x,dx,w,320)
	local t<const>,b<const>,v0<const>,v1<const> = gp0.texture_axis(y,dy,h,224)
	if frame.flip~=0 then u0,u1=w-1-u0,w-1-u1 end
	if surface_offset~=frame.offset then upload_pose(batch,frame.offset,w,h) end
	indexed.quad(batch,l,r,t,l,r,b,u0,u1,v0,v1,banks[frame.bank],mode_left)
end

function indexed.draw(batch,graphic,palette_offset,x,y,unit,height,mirror,clut)
	local frame<const>: *ic_pose = &poses[graphic]
	local w<const>,h<const> = frame.width,frame.height
	local left<const> = mirror and -frame.left-w or frame.left
	local x0<const>,x1<const> = x+((left*unit) >>> 8),x+(((left+w)*unit) >>> 8)
	local y0<const>,y1<const> = y+((frame.top*height) >>> 8),y+(((frame.top+h)*height) >>> 8)
	if x1<=0 or x0>=320 or y1<=0 or y0>=224 or x1<=x0 or y1<=y0 then return end

	if surface_offset~=frame.offset then upload_pose(batch,frame.offset,w,h) end
	local ink<const> = clut or banks[frame.bank+palette_offset]
	local flip<const> = (frame.flip~=0)~=(not not mirror)
	-- A quad interpolates the last UV to an exclusive edge. At native
	-- size let GP0 step exactly one texel per pixel, including mirrors.
	if unit==256 and height==256 then
		local flags<const> = flip and gp0.draw_mode_texture_rectangle_x_flip or 0
		if batch.word_count+(w>256 and 10 or 5)>batch.word_capacity then list.submit(batch) end
		for u=0,w-1,256 do
			local span<const> = math.min(w-u,256)
			batch:mode((u==0 and mode_left or mode_right)|flags)
			local p<const>: *word = batch.words+batch.word_count*4
			p[0]=rect_color
			p[1]=gp0.pair16(flip and x1-u-span or x0+u,y0)
			p[2]=ink|(flip and span-1 or 0)
			p[3]=gp0.pair16(span,h)
			batch.word_count=batch.word_count+4
		end
		return
	end
	local u0,u1=0,w-1
	if flip then u0,u1=u1,u0 end
	if w<=256 then
		indexed.quad(batch,x0,x1,y0,x0,x1,y1,u0,u1,0,h-1,ink,mode_left)
	else
		-- The full-size billboards and three cutaway poses span two UV pages.
		local edge<const> = x+(((left+(flip and w-256 or 256))*unit) >>> 8)
		indexed.quad(batch,x0,edge,y0,x0,edge,y1,u0&255,flip and 0 or 255,0,h-1,ink,flip and mode_right or mode_left)
		indexed.quad(batch,edge,x1,y0,edge,x1,y1,flip and 255 or 0,u1&255,0,h-1,ink,flip and mode_left or mode_right)
	end
end

indexed.banks=banks
return indexed
