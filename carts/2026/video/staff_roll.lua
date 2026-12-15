local rom<const> = require('bmsx/assets')
local image<const> = require('cartlib/gx/image')
local list<const> = require('cartlib/gx/command_list')
local projection<const> = require('content/credits').projection
local images<const> = require('video/illustrations')

-- GP0 rounds UV to nearest. Extend to texel centres outside the
-- viewport, but keep the exact shared boundary between atlas tiles.
local span<const> = function(origin,step,size,screen)
	local limit<const> = size*256
	local u<const> = math.max(0,(origin-128)//256)
	local end_u<const> = math.min(size-1,(origin+screen*step+127)//256)
	local left<const> = origin<128 and (step-1-origin)//step
		or (u*256+128-origin+step//2)//step
	local right<const> = origin+screen*step>limit-128 and (limit+step-1-origin)//step
		or (end_u*256+128-origin+step//2)//step
	return left,right,u,end_u
end

local zoom_tile<const> = function(batch,address,x,y,step,tint)
	local tile<const>: *gx_image = address
	local w<const>,h<const> = tile.size&65535,tile.size>>16
	if x>=w*256 or x+319*step<0 or y>=h*256 or y+223*step<0 then return end
	local l<const>,r<const>,u0<const>,u1<const> = span(x,step,w,320)
	local t<const>,b<const>,v0<const>,v1<const> = span(y,step,h,224)
	if batch.word_count+10>batch.word_capacity then list.submit(batch) end
	image.draw_quad(address,batch,u0,v0,u1,v0,u0,v1,u1,v1,l,t,r,t,l,b,r,b,tint,0)
end

-- 27d9c alternates the two 1d310 pivots on consecutive scanlines.
-- In visible coordinates the playfield samples about x=13 and x=332.
-- Clip each parity against the atlas seams once, before emitting rows.
local entrance<const> = function(batch,cursor,top,ox,oy,step,tint)
	local tile<const>: *gx_image = cursor
	local w<const>,h<const> = tile.size&65535,tile.size>>16
	for parity=0,1 do
		local origin<const> = (332-319*parity)*(256-step)-ox*256
		local limit<const> = w*256
		if origin<limit and origin+319*step>=0 then
			local left<const>,right<const>,u<const>,end_u<const> = span(origin,step,w,320)
			if batch.word_count+1+9*((h+1)//2)>batch.word_capacity then list.submit(batch) end
			for v=(parity-oy)&1,h-1,2 do
				local y<const> = top+oy+v
				image.draw_quad(cursor,batch,u,v,end_u,v,u,v,end_u,v,
					left,y,right,y,left,y+1,right,y+1,tint,0)
			end
		end
	end
end

local block<const> = function(batch,page,width,zoom,scroll,tint,arrival)
	local x<const> = (320-width)//2
	if arrival>=256 and zoom==0 and scroll==0 then
		images.panel(batch,page.image,x,page.y,width,page.h,0,tint)
		return
	end
	-- 1d236: (342-160) less ten samples of line fetch. The flipped
	-- playfield starts on the last 1/64 subpixel of the source cell.
	local step<const> = 256-math.min(255,zoom)
	local sx<const>,sy<const> = 172*zoom+252-x*256,scroll+252-page.y*256
	local src<const>: *gx_image = image.acquire(batch,page.image)
	if src.tiles==0 then
		zoom_tile(batch,page.image,sx,sy,step,tint)
		return
	end
	local count<const>: *word = src.tiles
	local cursor=src.tiles+sizeof(word)
	for i=1,*count do
		local offset<const>: *word = cursor+sizeof(gx_image)
		local ox<const>,oy<const> = (*offset)&65535,(*offset)>>16
		if arrival<256 then
			entrance(batch,cursor,page.y,ox,oy,arrival,tint)
		else
			zoom_tile(batch,cursor,sx-ox*256,sy-oy*256,step,tint)
		end
		cursor=cursor+sizeof(gx_image)+sizeof(word)
	end
end

local draw<const> = function(batch,game,f)
	local level<const> = f.credit_light
	local tint<const> = level==8 and 0xffffffff or 0xff000000|level*0x202020
	local head<const> = game.timelines:get('credits').head
	local zoom<const>,scroll<const> = projection(f.lens_start,head)
	local names<const> = f.names
	if names then
		local step<const> = names.start and 1+6*(head-names.start) or 256
		block(batch,names,320,zoom,scroll,tint,step)
	end
	if f.heading then
		local step<const> = f.heading_step
		if step~=0 then
			-- 1d216 keeps the heading baseline twenty rows below its top.
			local page<const> = f.heading
			images.panel(batch,page.image,32,page.y+20-(20*32)//step,256,(page.h*32)//step,0,tint)
		else
			block(batch,f.heading,256,zoom,scroll,tint,256)
		end
	end
	if f.publisher then images.panel(batch,rom.image_credit_publisher_addr,32,112,112,32,0,tint) end
end
return {draw=draw}
