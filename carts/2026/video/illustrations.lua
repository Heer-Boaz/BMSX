local image<const> = require('cartlib/gx/image')
local list<const> = require('cartlib/gx/command_list')
local art<const> = require('video/indexed')
local portraits<const> = require('content/portraits')

-- Slots describe the composition, not the resolution of the artwork.
-- Crop in destination space before submitting the large selection zoom.
local piece<const> = function(batch,src,x,y,w,h,flip,clut,limit,color)
	local left<const>,right<const> = math.max(0,x),math.min(320,x+w)
	local top<const>,bottom<const> = math.max(0,y),math.min(limit,y+h)
	if left>=right or top>=bottom then return end
	if batch.word_count+10>batch.word_capacity then list.submit(batch) end
	if w==src.width and h==src.height then
		if y+h>limit then
			src:draw_source_rect(batch,0,0,w,limit-y,x,y,color,flip,0,clut)
		else
			src:draw(batch,x,y,color,flip,0,clut)
		end
	else
		local u0<const>,u1<const> = (left-x)*src.width//w,(right-1-x)*src.width//w
		local v0<const>,v1<const> = (top-y)*src.height//h,(bottom-1-y)*src.height//h
		local a<const> = flip==1 and src.width-1-u0 or u0
		local b<const> = flip==1 and src.width-1-u1 or u1
		src:draw_quad(batch,a,v0,b,v0,a,v1,b,v1,left,top,right,top,left,bottom,right,bottom,color,0,clut)
	end
end

local panel<const> = function(batch,id,x,y,w,h,flip,tint,clut,reveal)
	if x>=320 or x+w<=0 or y>=224 or y+h<=0 then return end
	local src<const> = image.acquire(batch,id)
	local tiles<const> = src._tiles
	local limit<const> = reveal or 224
	local color<const> = tint or 0xffffffff
	if flip==0 and not clut and w==src.width and h==src.height and y+h<=limit then
		if tiles then
			if batch.word_count+5*#tiles>batch.word_capacity then list.submit(batch) end
			list.blit_offset_span(batch,tiles,x,y,color)
			return
		elseif color==0xffffffff then
			if batch.word_count+5>batch.word_capacity then list.submit(batch) end
			src:blit(batch,x,y)
			return
		end
	end
	if not tiles then
		piece(batch,src,x,y,w,h,flip,clut,limit,color)
		return
	end
	-- Project adjoining edges from the same origin: no cracks when a
	-- replacement spans texture pages, including mirrored portraits.
	for i=1,#tiles do
		local tile<const> = tiles[i]
		local u<const> = flip==1 and src.width-tile.offset_x-tile.width or tile.offset_x
		local v<const> = tile.offset_y
		local dx<const>,dy<const> = u*w//src.width,v*h//src.height
		piece(batch,tile,x+dx,y+dy,(u+tile.width)*w//src.width-dx,(v+tile.height)*h//src.height-dy,flip,clut,limit,color)
	end
end

local captain<const> = function(batch,port,pose,x,y,flip)
	panel(batch,portraits.captains[pose],x,y,48,32,flip,nil,art.banks[port==0 and 0x10f or 0x166])
end

-- The two pages are a single scrolling ribbon. The line program owns
-- the distortion and the shade, not a row of pre-rendered pictures.
struct ic_start_line
	step: u16
	offset: u16
	bank: u16
end
local lines<const>: *ic_start_line = require('cartlib/rom_dir').resource('ic_start').addr
local background<const> = function(batch,tick)
	local pages<const> = image.acquire(batch,'menu_background')._tiles
	for y=0,223 do
		local line<const>: *ic_start_line = &lines[y]
		local v<const> = y-32-tick
		local row<const> = v&31
		local step<const>,ink<const> = line->step,art.banks[line->bank]
		local u=((63+tick+((v//32)%6)*64)<<8)+line->offset
		local x=0
		while x<320 do
			local col<const> = u&65535
			local count<const> = math.min(320-x,-((col-65536)//step))
			local page<const> = pages[1+((u>>16)&1)]
			art.quad(batch,x,x+count,y,x,x+count,y+1,col>>8,(col+(count-1)*step)>>8,row,row,
				ink,page._blit_draw_mode)
			u=u+count*step;x=x+count
		end
	end
end
return {panel=panel,captain=captain,background=background}
