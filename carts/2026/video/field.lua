local list<const> = require('cartlib/gx/command_list')
local gp0<const> = require('cartlib/gx/gp0')
local dma<const> = require('cartlib/dma')
local planes<const> = require('video/stadium_planes')
local camera<const> = require('video/camera')
local atlas<const> = require('cartlib/gx/atlas')
local vram<const> = require('cartlib/gx/vram')
local upload<const> = require('cartlib/gx/upload').packed16
local rom<const> = require('cartlib/rom_dir')
local divu<const> = require('game/words').divu

-- 69b0 changes horizontal scroll only when the quantised zoom changes;
-- 6a26 supplies the source row. Rays depend on the lens, not camera XY.
-- Adjacent rows with the same zoom share one GP0 span across the page.
struct ic_field_ray
	x: word
	dist: word
	dx: u16
	last: u16
end
bss rays: ic_field_ray[224]
-- At most three 256-texel pages across 320 pixels at F3 step <=256.
-- The target origin is GPU state, not baked into this reusable DMA list.
bss field_packets: word[224*3*10]
local raster_x,raster_y,raster_pk,raster_ink,word_count,last_mode
local previous_angle,previous_height,previous_focal,built

-- Field strips and their packet addresses have the same lifetime. The
-- cabinet needs none of these pages, and penalties need just six of ten.
local pages<const>,modes<const> = {},{}
local palette,bank,active_pitch,active_shade

local release_after<const> = function(count)
	for i=#pages,count+1,-1 do
		vram.release(pages[i])
		pages[i]=nil
	end
end

local release<const> = function()
	release_after(0)
	if palette then vram.release(palette) end
	palette,active_pitch,raster_x=nil,nil,nil
end

local select_pitch<const> = function(pk,shade)
	local src=rom.resource(pk and 'ic_pk_pitch' or 'ic_pitch').addr
	if not palette then
		palette=atlas.allocate(256,1,16,1)
		bank=gp0.uv_clut(0,0,palette.x,palette.y)
	end
	upload(src+512*shade,palette.x,palette.y,256,1)
	active_shade=shade
	if active_pitch==pk then return end
	active_pitch=pk
	local count<const> = pk and 6 or 10
	release_after(count)
	for i=#pages+1,count do
		local page<const> = atlas.allocate(128,256,128,256)
		pages[i]=page
		modes[i-1]=gp0.palette8_draw_mode(page.x,0,page.y,0)
	end
	src=src+(pk and 512 or 2048)
	for i=0,count-1 do
		local page<const> = pages[i+1]
		upload(src+i*65536,page.x,page.y,128,256)
	end
end

local draw<const> = function(match,batch,pk,ink)
	local c<const>,rim<const> = match.tracking,pk and 496 or 432
	if not previous_angle then planes.init() end
	local shade<const> = (pk or match.round==1) and 0 or match.turf+1
	if active_pitch~=pk or active_shade~=shade then select_pitch(pk,shade) end
	local edge<const> = camera.field_edge(c,match.scroll_y,rim)
	if previous_angle~=c.projected_angle or previous_height~=c.projected_height or previous_focal~=c.projected_focal then
		previous_angle,previous_height,previous_focal=c.projected_angle,c.projected_height,c.projected_focal
		built=-1;raster_x=nil
	end
	if built<edge then
		local product<const> = 2*c.cos*c.projected_focal
		local first=built>=0 and rays[built].last or 0
		local previous=built>=0 and rays[built].dx or 0
		local x=built>=0 and rays[built].x or 0
		for n=built+1,edge do
			local sc<const> = c.base+n*c.slope
			local dx<const> = ((0x1000000//sc-1)&255)+1
			if dx~=previous then
				-- (scale-1) * 2c00 / scale in the F3 rowscroll register.
				local scroll<const> = 0x2c00-((0x2c000000+sc-1)//sc)
				x=4*(scroll-63)+10*(dx-256)
				previous=dx;first=n
			end
			local r<const>: *ic_field_ray = &rays[n]
			r->x=x;r->dx=dx;r->last=first
			r->dist=divu((n*c.projected_height)<<16,product-2*n*c.sin)
		end
		built=edge
	end
	if raster_x~=match.scroll_x or raster_y~=match.scroll_y or raster_pk~=pk or raster_ink~=ink then
		raster_x,raster_y,raster_pk,raster_ink=match.scroll_x,match.scroll_y,pk,ink
		local p: *word = &field_packets[0]
		last_mode=-1
		local mid<const> = (pk and 0x10000 or 0x18000)-(match.scroll_x<<8)
		local stride<const> = pk and 3 or 5
		local bottom<const> = rim-1-match.scroll_y
		local n=edge
		while n>=0 do
			local r<const>: *ic_field_ray = &rays[n]
			local low=r->last
			local v<const> = bottom-r->dist
			local end_v=bottom-rays[low].dist
			if (v~end_v)&~255~=0 then
				-- A ray group can straddle a texture page, especially during
				-- the shootout's head-on, zero-slope zoom. Split at the seam.
				local lo,hi=low,n
				while lo<hi do
					local j<const> = (lo+hi)>>1
					if bottom-rays[j].dist>=(v|255)+1 then lo=j+1 else hi=j end
				end
				low=lo;end_v=bottom-rays[lo].dist
			end
			local top<const>,end_y<const> = (223-n)<<16,(224-low)<<16
			local step<const> = r->dx
			local u=mid+r->x
			local x=0
			while x<320 do
				local col,page,limit
				if u<0 then
					-- The two exterior strips at 3125e and 31262 are identical.
					col=u+(64<<8);page=0;limit=64
				else
					col=u&65535;page=u>>16;limit=256
				end
				local stop=x+(-((col-(limit<<8))//step))
				if stop>320 then stop=320 end
				local next_col<const> = col+(stop-x)*step
				local u0<const>,u1<const> = col>>8,math.min(limit-1,next_col>>8)
				local mode<const> = modes[(v>>8)*stride+page]
				if mode~=last_mode then *p=gp0.draw_mode|mode;p=p+4;last_mode=mode end
				p[0]=ink
				p[1]=top|x;p[2]=bank|gp0.uv(u0,v)
				p[3]=top|stop;p[4]=gp0.uv_texpage(u1,v,mode)
				p[5]=end_y|x;p[6]=gp0.uv(u0,end_v)
				p[7]=end_y|stop;p[8]=gp0.uv(u1,end_v)
				p=p+36;u=u+next_col-col;x=stop
			end
			n=low-1
		end
		word_count=(p-&field_packets[0])>>2
	end
	list.submit(batch)
	dma.copy_to_gp0(&field_packets[0],word_count)
	dma.wait0_idle()
	batch.draw_mode=last_mode
	if edge<223 then planes.terrace(batch,match,pk,223-edge,rays[edge].dx,0x6c000+rays[edge].x-(match.scroll_x<<8)) end
end
return {draw=draw,release=release}
