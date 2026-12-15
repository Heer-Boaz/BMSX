local rom<const> = require('bmsx/assets')
local atlas<const> = require('cartlib/gx/atlas')
local gp0<const> = require('cartlib/gx/gp0')
local upload<const> = require('cartlib/gx/upload').packed16
local list<const> = require('cartlib/gx/command_list')
local indexed<const> = require('video/indexed')
local quad<const> = indexed.quad
local divs<const> = require('game/words').divs

-- PF2/PF3 share 128 pens. Keep normal rows in one page and only the
-- visible rows of the current goal celebration in five replaceable slots.
local stadium<const> = rom.bin_ic_stadium_addr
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
-- scroll. Source Y advances linearly through 16-texel map bands.
local terrace<const> = function(batch,match,pk,height,dx,dy,origin,offset_y)
	local v=((512+offset_y)<<16)-1-0xff00-(height-1)*dy
	local frame<const> = match.crowd.frame
	local cheer<const> = frame>=4
	local top<const> = (cheer and 352 or 400)<<16
	local y=0
	if v<top then y=-((v-top)//dy);v=v+y*dy end
	while y<height and v<(512<<16) do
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
		-- Within a band merge runs with the same integer source stride.
		-- The bottom vertex is exclusive, not the last sampled texel.
		local limit<const> = y+h
		while y<limit do
			local first<const> = v>>16
			local stride<const> = ((v+dy)>>16)-first
			-- The fractional part drifts until the next carry or borrow.
			local drift<const> = dy-(stride<<16)
			local n=limit-y
			if drift>0 then n=math.min(n,1+(65535-(v&65535))//drift)
			elseif drift<0 then n=math.min(n,1+(v&65535)//-drift) end
			local x,ux=0,u
			while x<320 do
				local col<const> = ux&65535
				local w<const> = math.min(320-x,-((col-65536)//dx))
				local ty<const> = base+(row==31 and (((ux>>16)&1)<<4) or 0)+(first&15)
				quad(batch,x,x+w,y,x,x+w,y+n,col>>8,math.min(255,(col+w*dx)>>8),
					ty,ty+n*stride,stand_clut,mode)
				x=x+w;ux=ux+w*dx
			end
			v=v+n*dy;y=y+n
		end
	end
end

-- 62b600: PF3 is above the field sprites and below the overlays.
-- e56c projects the six repeats of tile 05ff from the near post up.
local goal_mesh<const> = function(batch,variant,posts)
	local near<const>,far<const> = posts[1],posts[2]
	if not far.visible then return end
	local near_x<const>,near_y<const>,near_sc<const> = near.x,near.roof,near.scale
	local far_x<const>,far_y<const>,far_sc<const> = far.x,far.roof,far.scale
	local rows<const> = near_y-far_y
	local first<const>,last<const> = math.max(0,near_y-224),math.min(rows,near_y)
	if first>=last then return end
	local command<const> = indexed.triangle_color
	local du<const> = divs((near_x-far_x)<<16,rows)<<6
	local dz<const> = divs(far_sc-near_sc,rows)
	local dv<const> = (96<<16)//rows
	local xq=((11+near_x)<<22)-first*du
	local sc=near_sc+first*dz
	local v=first*dv
	for j=first,last-1 do
		local z<const> = 0x1000000//sc
		local step<const> = ((z-1)&255)+1
		-- 61e + e572: combining the page base and the two scroll
		-- registers cancels the 331-pixel bias except in this quotient.
		local q<const> = divs(xq,sc)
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
			list.textured_span(batch,command,stand_mode,stand_clut,l,r,y,a,b,ty)
		end
		xq=xq-du;sc=sc+dz;v=v+dv
	end
end
return {init=init,terrace=terrace,goal_mesh=goal_mesh}
