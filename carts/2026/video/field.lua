local list<const> = require('cartlib/gx/command_list')
local camera<const> = require('video/camera')
local first_round<const> = require('rules/cabinet').first_round
local words<const> = require('game/words')
local indexed<const> = require('video/indexed')
local gp0<const> = require('cartlib/gx/gp0')
local planes<const> = require('video/stadium_planes')
local atlas<const> = require('cartlib/gx/atlas')
local vram<const> = require('cartlib/gx/vram')
local upload<const> = require('cartlib/gx/upload').packed16
local rom<const> = require('bmsx/assets')

-- 69b0 latches horizontal scroll only on a change of quantised zoom.
-- The lens determines these runs and the distance of each scanline
-- from the camera (6a26), independently of the position on the pitch.
struct pitch_ray
	origin: word
	distance: u16
	step: u16
	first: u16
end
bss rays: pitch_ray[224]
local previous_angle,previous_height,previous_focal,built

-- The cabinet needs no pitch pages, and penalties need just six of eight.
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
	palette,active_pitch=nil,nil
end

local select_pitch<const> = function(pk,shade)
	local src=pk and rom.bin_ic_pk_pitch_addr or rom.bin_ic_pitch_addr
	if not palette then
		palette=atlas.allocate(256,1,16,1)
		bank=gp0.uv_clut(0,0,palette.x,palette.y)
	end
	upload(src+512*shade,palette.x,palette.y,256,1)
	active_shade=shade
	if active_pitch==pk then return end
	active_pitch=pk
	-- Only the first four allocations have the same extent in both views.
	local count<const> = pk and 6 or 8
	release_after(4)
	for i=#pages+1,count do
		local height<const> = (pk or i<=4) and 256 or 193
		local page<const> = atlas.allocate(128,height,128,256)
		pages[i]=page
		modes[i-1]=gp0.palette8_draw_mode(page.x,0,page.y,0)
	end
	src=src+(pk and 512 or 2048)
	for i=0,count-1 do
		local page<const> = pages[i+1]
		upload(src,page.x,page.y,128,page.height)
		src=src+(page.height<<8)
	end
end

local project_ground<const> = function(c,edge)
	local product<const> = 2*c.cos*c.projected_focal
	local first,step,origin=0,0,0
	if built>=0 then
		local last<const>: *pitch_ray = &rays[built]
		first,step,origin=last.first,last.step,last.origin
	end
	for n=built+1,edge do
		local scale<const> = c.base+n*c.slope
		local dx<const> = ((0x1000000//scale-1)&255)+1
		local distance<const> = words.divu((n*c.projected_height)<<16,product-2*n*c.sin)
		if dx~=step then
			local scroll<const> = 0x2c00-((0x2c000000+scale-1)//scale)
			origin=4*(scroll-63)+10*(dx-256)
			first,step=n,dx
		elseif n>first+1 and distance-rays[n-1].distance~=rays[n-1].distance-rays[n-2].distance then
			-- A quad can only advance V at one rate. Split on a change
			-- of source stride without disturbing the horizontal latch.
			first=n
		end
		local ray<const>: *pitch_ray = &rays[n]
		ray.origin=origin
		ray.step=step
		ray.first=first
		ray.distance=distance
	end
	built=edge
end

local draw_ground<const> = function(batch,axis,bottom,pk,edge)
	local stride<const> = pk and 3 or 4
	local command<const> = indexed.triangle_color
	local n=edge
	-- When PF2 pans past the track before the split catches up,
	-- the preceding unpopulated map rows are transparent.
	while rays[n].distance>bottom do n=n-1 end
	while n>=0 do
		local ray<const>: *pitch_ray = &rays[n]
		local low=ray.first
		local v<const> = bottom-ray.distance
		-- Split even a head-on, constant-zoom run at a vertical page seam.
		local dv=0
		if low<n then
			dv=ray.distance-rays[n-1].distance
			if bottom-rays[low].distance>(v|255) then low=n-(255-(v&255))//dv end
		end
		local top<const>,stop<const> = 223-n,224-low
		local step<const> = ray.step
		local row<const> = (v>>8)*stride
		local v0<const> = v&255
		local v1<const> = math.min(255,v0+(stop-top)*dv)
		local u<const> = axis+ray.origin
		for page=u//65536,(u+319*step)//65536 do
			local origin<const> = page<0 and u+0x4000 or u-(page<<16)
			local left<const>,right<const>,u0<const>,u1<const> = gp0.texture_axis(origin,step,page<0 and 64 or 256,320)
			-- Both exterior 64-texel repeats share the first packed strip.
			local mode<const> = modes[row+((page<0 or page==4) and 0 or page)]
			if page==4 then
				if batch.word_count+12>batch.word_capacity then list.submit(batch) end
				batch:texture_window(0x18)
			end
			if low==n then
				list.textured_span(batch,command,mode,bank,left,right,top,u0,u1,v0)
			else
				indexed.quad(batch,left,right,top,left,right,stop,u0,u1,v0,v1,bank,mode)
			end
			if page==4 then batch:texture_window(0) end
		end
		n=low-1
	end
end

local draw<const> = function(match,batch,pk)
	local c<const>,rim<const> = match.tracking,pk and 496 or 432
	if not previous_angle then planes.init() end
	-- 3DE6 only replaces the starting palette after qualification.
	local shade<const> = (pk or match.round==first_round) and 0 or match.turf+1
	if active_pitch~=pk or active_shade~=shade then select_pitch(pk,shade) end
	local x<const>,y<const> = c.raster_x,c.raster_y
	local edge<const> = camera.field_edge(c,c.split_y,rim)
	if previous_angle~=c.projected_angle or previous_height~=c.projected_height or previous_focal~=c.projected_focal then
		previous_angle,previous_height,previous_focal=c.projected_angle,c.projected_height,c.projected_focal
		built=-1
	end
	if edge>built then project_ground(c,edge) end
	draw_ground(batch,((pk and 256 or 384)-x)<<8,rim-y-1,pk,edge)
	if edge<223 then
		local far<const>: *pitch_ray = &rays[edge]
		local dy<const> = words.divu(-1,c.base+(edge+1)*c.slope)
		planes.terrace(batch,match,pk,223-edge,far.step,dy,((1728-x)<<8)+far.origin,c.split_y-y)
	end
end
return {draw=draw,release=release}
