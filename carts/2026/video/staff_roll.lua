local images<const> = require('video/illustrations')
local image<const> = require('cartlib/gx/image')
local list<const> = require('cartlib/gx/command_list')

-- During the zoom the matrix lettering expands in 16-texel cells. Each
-- 32-texel line has its own baseline. Rounding just the outside of a
-- card would shift the interior strokes as the magnification changes.
local block<const> = function(batch,page,width,scale,cy,tint)
	local inset<const> = (320-width)//2
	if scale==256 then
		images.panel(batch,page.image,inset,page.y,width,page.h,0,tint)
		return
	end
	local x<const> = (160-(160*scale)//256)*16+(inset//16)*scale
	local y<const> = (cy<<8)+(page.y-cy)*scale
	if y>=224<<8 or y+page.h*scale<=0 then return end
	local src<const> = image.acquire(batch,page.image)
	local tiles<const> = src._tiles
	local dx<const>,dy<const> = (width//16)*scale,(page.h//16)*scale
	local first<const> = ((-x*src.width)//(16*dx))*16
	local last<const> = (((320*16-x)*src.width)//(16*dx))*16
	for i=1,tiles and #tiles or 1 do
		local tile<const> = tiles and tiles[i] or src
		local ox<const>,oy<const> = tiles and tile.offset_x or 0,tiles and tile.offset_y or 0
		local u0<const>,u1<const> = math.max(0,first-ox),math.min(tile.width-1,last-ox)
		for v=0,tile.height-1,16 do
			local line<const> = (oy+v)&~31
			local base<const> = (y+16*((line*dy)//src.height))//256
			local h<const> = math.min(16,tile.height-v)
			local y0<const> = base+((v&16)*dy)//(16*src.height)
			local y1<const> = base+(((v&16)+h)*dy)//(16*src.height)
			local top<const>,bottom<const> = math.max(0,y0),math.min(224,y1)
			if top<bottom then
				local a<const> = v+(top-y0)*h//(y1-y0)
				local b<const> = v+(bottom-1-y0)*h//(y1-y0)
				for u=u0,u1,16 do
					local w<const> = math.min(16,tile.width-u)
					local x0<const> = (x+(ox+u)*dx//src.width)//16
					local x1<const> = (x+(ox+u+w)*dx//src.width)//16
					local left<const>,right<const> = math.max(0,x0),math.min(320,x1)
					if left<right then
						local l<const> = u+(left-x0)*w//(x1-x0)
						local r<const> = u+(right-1-x0)*w//(x1-x0)
						if batch.word_count+10>batch.word_capacity then list.submit(batch) end
						tile:draw_quad(batch,l,a,r,a,l,b,r,b,left,top,right,top,left,bottom,right,bottom,tint,0)
					end
				end
			end
		end
	end
end

local draw<const> = function(batch,f,level)
	local tint<const> = level==8 and 0xffffffff or 0xff000000|level*0x202020
	local scale<const> = 65536//(256-math.min(255,f.credit_zoom))
	if f.names then block(batch,f.names,320,scale,f.pivot_y,tint) end
	if f.heading then block(batch,f.heading,256,scale,f.pivot_y,tint) end
	if f.publisher then images.panel(batch,'credit_publisher',32,112,112,32,0,tint) end
end
return {draw=draw}
