local rom<const> = require('cartlib/rom_dir')
local atlas<const> = require('cartlib/gx/atlas')
local gp0<const> = require('cartlib/gx/gp0')
local upload<const> = require('cartlib/gx/upload').packed16
local quad<const> = require('video/indexed').quad
local divs<const> = require('game/words').divs

-- PF2/PF3 share 128 pens. Keep normal rows in one page and only the
-- visible rows of the current goal celebration in five replaceable slots.
local stadium<const> = rom.resource('ic_stadium').addr
local terrace_rows<const>: *u8 = stadium
local stand,events,stand_mode,event_mode,stand_clut
local stand_loaded=0
bss cheer_tags: u8[5]
local init<const> = function()
	stand=atlas.allocate(128,256,128,256)
	events=atlas.allocate(128,112,128,256)
	stand_mode=gp0.palette8_draw_mode(stand.x,0,stand.y,0)
	event_mode=gp0.palette8_draw_mode(events.x,0,events.y,0)
	local palette<const> = atlas.allocate(128,1,16,1)
	stand_clut=gp0.uv_clut(0,0,palette.x,palette.y)
	upload(stadium+96,palette.x,palette.y,128,1)
	upload(stadium+352+15*4096,events.x,events.y,128,32)
	upload(stadium+352+17*4096,stand.x,stand.y+240,72,16)
end

-- Beyond the last ground line PF2 keeps its horizontal zoom and
-- scroll. Source Y then advances linearly. Split only at map-band and
-- texture-page boundaries; no per-pixel CPU drawing or per-frame atlas.
local terrace<const> = function(batch,match,pk,height,dx,origin)
	local c<const> = match.tracking
	local dy<const> = c.wall_dy
	local v=(512<<16)-1-0xff00-(height-1)*dy
	local frame<const> = match.crowd_frame
	local cheer<const> = frame>=4
	local top<const> = (cheer and 352 or 400)<<16
	local y=0
	if v<top then y=-((v-top)//dy);v=v+y*dy end
	while y<height do
		local row<const> = v>>20
		local h<const> = math.min(height-y,-((v-((row+1)<<20))//dy))
		local u=origin
		local mode,base
		if row==31 then
			if pk then u=u-0xc000 end -- 31346 instead of 312d6
			mode=event_mode;base=0
		elseif cheer then
			local id<const> = terrace_rows[24+(frame-4)*9+row-22]
			local slot<const> = id%5
			if cheer_tags[slot]~=id+1 then
				-- Within a frame these slots only alias identical repeated rows.
				upload(stadium+352+17*4096+2304+id*4096,events.x,events.y+32+16*slot,128,16)
				cheer_tags[slot]=id+1
			end
			mode=event_mode;base=32+16*slot
		else
			local id<const> = terrace_rows[frame*6+row-25]
			local bit<const> = 1<<id
			if stand_loaded&bit==0 then
				upload(stadium+352+id*4096,stand.x,stand.y+16*id,128,16)
				stand_loaded=stand_loaded|bit
			end
			mode=stand_mode;base=16*id
		end
		local end_y<const> = y+h
		while y<end_y do
			local sy<const> = v>>16
			local next_y<const> = math.min(end_y,y-((v-((sy+1)<<16))//dy))
			local x,ux=0,u
			while x<320 do
				local col<const> = ux&65535
				local w<const> = math.min(320-x,-((col-65536)//dx))
				local ty<const> = base+(row==31 and (((ux>>16)&1)<<4) or 0)+(sy&15)
				quad(batch,x,x+w,y,x,x+w,next_y,col>>8,math.min(255,(col+w*dx)>>8),
					ty,ty,stand_clut,mode)
				x=x+w;ux=ux+w*dx
			end
			v=v+(next_y-y)*dy;y=next_y
		end
	end
end

-- e3ee..e5ce, flipped PF3. Each output row has its own horizontal
-- zoom, rowscroll and column scroll. The six repetitions of tile 05ff
-- fill a 16x96 source; transparent holes are not painted field green.
local goal_mesh<const> = function(batch,variant,near_x,near_y,near_sc,far_x,far_y,far_sc)
	local rows<const> = near_y-far_y
	if rows<=0 then return end
	local du<const> = divs((near_x-far_x)<<16,rows)
	local dz<const> = divs(far_sc-near_sc,rows)
	local dv<const> = (96<<16)//rows
	local first<const>,last<const> = math.max(0,near_y-224),math.min(rows,near_y)
	local xq=((11+near_x)<<16)-first*du
	local sc=near_sc+first*dz
	local v=first*dv
	for j=first,last-1 do
		local z<const> = 0x1000000//sc
		local step<const> = ((z-1)&255)+1
		-- 61e + e572: combining the page base and the two scroll
		-- registers cancels the 331-pixel bias except in this quotient.
		local q<const> = divs(xq<<6,sc)
		-- DIVSL at e596 keeps the negative zoom remainder in D4.
		-- e5b6 feeds it back into the low six rowscroll bits.
		local fine<const> = (((0x1000000-z*sc)<<4)-((q>>16)&65535))//65536
		local start=(4*(q-fine-1)-10*step-4096)&0x1ffff
		if start>0x1f000 then start=start-0x20000 end
		local l<const>,r<const> = math.max(0,-((-start)//step)),math.min(320,-((-start-4096)//step))
		if l<r then
			local a,b=(l*step-start)>>5,(r*step-start)>>5
			-- The 128 mesh samples occupy U=8..135 between transparent ends.
			if variant==0 then a,b=135-a,135-b else a,b=8+a,8+b end
			local y<const>,ty<const> = near_y-1-j,255-((v>>16)&15)
			quad(batch,l,r,y,l,r,y+1,a,b,ty,ty,stand_clut,stand_mode)
		end
		xq=xq-du;sc=sc+dz;v=v+dv
	end
end
return {init=init,terrace=terrace,goal_mesh=goal_mesh}
