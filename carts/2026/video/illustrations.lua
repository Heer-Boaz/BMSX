local gp0<const> = require('cartlib/gx/gp0')
local rom<const> = require('bmsx/assets')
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
	local tile<const>: *gx_image = src
	local width<const>,height<const> = tile.size&65535,tile.size>>16
	if w==width and h==height then
		if y+h>limit then
			image.draw_source_rect(src,batch,0,0,w,limit-y,x,y,color,flip,0,clut)
		else
			image.draw(src,batch,x,y,color,flip,0,clut)
		end
	else
		local u0<const>,u1<const> = (left-x)*width//w,(right-1-x)*width//w
		local v0<const>,v1<const> = (top-y)*height//h,(bottom-1-y)*height//h
		local a<const> = flip==1 and width-1-u0 or u0
		local b<const> = flip==1 and width-1-u1 or u1
		image.draw_quad(src,batch,a,v0,b,v0,a,v1,b,v1,left,top,right,top,left,bottom,right,bottom,color,0,clut)
	end
end

local panel<const> = function(batch,id,x,y,w,h,flip,tint,clut,reveal)
	if x>=320 or x+w<=0 or y>=224 or y+h<=0 then return end
	local src<const>: *gx_image = image.acquire(batch,id)
	local width<const>,height<const> = src.size&65535,src.size>>16
	local limit<const> = reveal or 224
	local color<const> = tint or 0xffffffff
	if src.tiles==0 then
		if not clut and color==0xffffffff and flip==0 and w==width and h==height and y+h<=limit then
			if batch.word_count+5>batch.word_capacity then list.submit(batch) end
			image.blit(id,batch,x,y)
			return
		end
		piece(batch,id,x,y,w,h,flip,clut,limit,color)
		return
	end
	local count<const>: *word = src.tiles
	if flip==0 and not clut and w==width and h==height and y+h<=limit then
		if batch.word_count+5*(*count)>batch.word_capacity then list.submit(batch) end
		list.blit_offset_span(batch,src.tiles,x,y,color)
		return
	end
	-- Project shared edges only once in the parent's coordinate system.
	local cursor=src.tiles+sizeof(word)
	for i=1,*count do
		local tile<const>: *gx_image = cursor
		local offset<const>: *word = cursor+sizeof(gx_image)
		local tw<const>,th<const> = tile.size&65535,tile.size>>16
		local ox<const>,v<const> = (*offset)&65535,(*offset)>>16
		local u<const> = flip==1 and width-ox-tw or ox
		local dx<const>,dy<const> = u*w//width,v*h//height
		piece(batch,cursor,x+dx,y+dy,(u+tw)*w//width-dx,(v+th)*h//height-dy,flip,clut,limit,color)
		cursor=cursor+sizeof(gx_image)+sizeof(word)
	end
end

-- 1d216 anchors PF zoom/scroll at the centre of the 320x224 active area.
local frame<const> = function(batch,id,x,y,w,h,unit,flip,clut)
	local left = 160+((x-160)*unit)//256
	if flip==1 then left=left+(-w*unit)//256 end
	panel(batch,id,left,112+((y-112)*unit)//256,(w*unit)//256,(h*unit)//256,flip,nil,clut)
end

local lighten<const> = function(batch,age)
	-- 1b87e / 4582 lighten RGB channels by six every second tick,
	-- saturating at DAC e4, not ff. Add with headroom, then remove it.
	local delta<const> = math.min(31,((6*(age//2))>>3)+3)*8
	if batch.word_count+8>batch.word_capacity then list.submit(batch) end
	batch:mode(gp0.draw_mode_blend_add)
	batch:semitransparent_rect(0,0,320,224,delta*0x010101)
	batch:mode(gp0.draw_mode_blend_subtract)
	batch:semitransparent_rect(0,0,320,224,0x181818)
end

local captain<const> = function(batch,port,pose,x,y,flip)
	panel(batch,portraits.captains[pose],x,y,48,32,flip,nil,art.banks[port==0 and 0x10f or 0x166])
end

-- Bend the scrolling ribbon with a mesh. A strip ends at a texture
-- repeat or a mesh ring; the GPU interpolates between the two edges.
struct ic_start_line
	step: u16
	offset: u16
	bank: u16
end
local lines<const>: *ic_start_line = rom.bin_ic_start_addr
local background<const> = function(batch,tick,minimum_ink)
	local ribbon<const>: *gx_image = image.acquire(batch,rom.image_menu_background_addr)
	local first<const> = ribbon.tiles+sizeof(word)
	local y=0
	while y<224 do
		local v<const> = y-32-tick
		local row<const> = v&31
		local bottom<const> = math.min(224,(y|7)+1,y+32-row)
		local upper<const>: *ic_start_line = &lines[y]
		local lower<const>: *ic_start_line = &lines[math.min(223,bottom)]
		local middle<const>: *ic_start_line = &lines[(y+bottom)>>1]
		local phase<const> = (63+tick+((v//32)%6)*64)<<8
		local a<const>,b<const> = phase+upper.offset,phase+lower.offset
		local du<const>,dv<const> = upper.step,lower.step
		local u=math.min(a,b)
		local stop<const> = math.max(a+320*du,b+320*dv)
		while u<stop do
			local edge<const> = math.min(stop,(u|65535)+1)
			local tile<const>: *gx_image = first+((u>>16)&1)*(sizeof(gx_image)+sizeof(word))
			local page<const>: *gx_page = tile.page
			art.quad(batch,(u-a)//du,(edge-a)//du,y,(u-b)//dv,(edge-b)//dv,bottom,
				(u>>8)&255,((edge-1)>>8)&255,row,row+bottom-y-1,art.banks[math.max(minimum_ink,middle.bank)],page.mode)
			u=edge
		end
		y=bottom
	end
end
return {panel=panel,frame=frame,lighten=lighten,captain=captain,background=background}
