local rom<const> = require('bmsx/assets')
local image<const> = require('cartlib/gx/image')
local list<const> = require('cartlib/gx/command_list')
local images<const> = require('video/illustrations')

-- The GPU scales each complete credit panel about the same pivot.
local block<const> = function(batch,page,width,scale,cy,tint)
	local w<const> = width*scale//256
	local y<const> = cy+(page.y-cy)*scale//256
	images.panel(batch,page.image,(320-w)//2,y,w,page.h*scale//256,0,tint)
end

-- 27d9c alternates the two 1d310 pivots on consecutive scanlines.
-- In visible coordinates the playfield samples about x=13 and x=332.
-- Clip each parity against the atlas seams once, before emitting rows.
local entrance<const> = function(batch,page,step,tint)
	local src<const>: *gx_image = image.acquire(batch,page.image)
	local count<const>: *word = src.tiles
	local cursor=src.tiles+sizeof(word)
	for i=1,*count do
		local tile<const>: *gx_image = cursor
		local offset<const>: *word = cursor+sizeof(gx_image)
		local ox<const>,oy<const> = (*offset)&65535,(*offset)>>16
		local w<const>,h<const> = tile.size&65535,tile.size>>16
		for parity=0,1 do
			local origin<const> = (332-319*parity)*(256-step)-ox*256
			local limit<const> = w*256
			if origin<limit and origin+319*step>=0 then
				-- GP0 rounds UV to nearest. Extend to the adjacent texel
				-- centres outside the viewport, but share exact tile edges.
				local u<const> = math.max(0,(origin-128)//256)
				local end_u<const> = math.min(w-1,(origin+320*step+127)//256)
				local left<const> = origin<128 and (step-1-origin)//step
					or (u*256+128-origin+step//2)//step
				local right<const> = origin+320*step>limit-128 and (limit+step-1-origin)//step
					or (end_u*256+128-origin+step//2)//step
				if batch.word_count+1+9*((h+1)//2)>batch.word_capacity then list.submit(batch) end
				for v=(parity-oy)&1,h-1,2 do
					local y<const> = page.y+oy+v
					image.draw_quad(cursor,batch,u,v,end_u,v,u,v,end_u,v,
						left,y,right,y,left,y+1,right,y+1,tint,0)
				end
			end
		end
		cursor=cursor+sizeof(gx_image)+sizeof(word)
	end
end

local draw<const> = function(batch,game,f)
	local level<const> = f.credit_light
	local tint<const> = level==8 and 0xffffffff or 0xff000000|level*0x202020
	local scale<const> = 65536//(256-math.min(255,f.credit_zoom))
	local names<const> = f.names
	if names then
		local step<const> = names.start and 1+6*(game.timelines:get('credits').head-names.start) or 256
		if step<256 then
			entrance(batch,names,step,tint)
		else
			block(batch,names,320,scale,f.pivot_y,tint)
		end
	end
	if f.heading then
		local step<const> = f.heading_step
		if step~=0 then
			-- 1d216 keeps the heading baseline twenty rows below its top.
			local page<const> = f.heading
			images.panel(batch,page.image,32,page.y+20-(20*32)//step,256,(page.h*32)//step,0,tint)
		else
			block(batch,f.heading,256,scale,f.pivot_y,tint)
		end
	end
	if f.publisher then images.panel(batch,rom.image_credit_publisher_addr,32,112,112,32,0,tint) end
end
return {draw=draw}
