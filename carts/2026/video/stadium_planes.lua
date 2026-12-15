local rom<const> = require('bmsx/assets')
local atlas<const> = require('cartlib/gx/atlas')
local gp0<const> = require('cartlib/gx/gp0')
local upload<const> = require('cartlib/gx/upload').packed16
local list<const> = require('cartlib/gx/command_list')
local quad<const> = require('video/indexed').quad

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
-- scroll. Source Y then advances linearly. Split only at map-band and
-- texture-page boundaries; no per-pixel CPU drawing or per-frame atlas.
local terrace<const> = function(batch,match,pk,height,dx,dy,origin)
	local v=(512<<16)-1-0xff00-(height-1)*dy
	local frame<const> = match.crowd.frame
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
		local x=0
		local first<const> = (v>>16)&15
		local last<const> = ((v+(h-1)*dy)>>16)&15
		while x<320 do
			local col<const> = u&65535
			local w<const> = math.min(320-x,-((col-65536)//dx))
			local ty<const> = base+(row==31 and (((u>>16)&1)<<4) or 0)
			quad(batch,x,x+w,y,x,x+w,y+h,col>>8,math.min(255,(col+w*dx)>>8),
				ty+first,ty+last,stand_clut,mode)
			x=x+w;u=u+w*dx
		end
		v=v+h*dy;y=y+h
	end
end

-- Stretch the six repeats of the net between the projected roof posts.
-- The transparent weave uses the stadium palette and mirrors with the goal.
-- 62b600: PF3 is above the field sprites and below the overlays.
local goal_mesh<const> = function(batch,variant,posts)
	local near<const>,far<const> = posts[1],posts[2]
	if not far.visible then return end
	local near_x<const>,near_y<const>,near_sc<const> = near.x,near.roof,near.scale
	local far_x<const>,far_y<const>,far_sc<const> = far.x,far.roof,far.scale
	if near_y<=far_y then return end
	local u0<const>,u1<const> = variant==0 and 135 or 8,variant==0 and 7 or 136
	-- Repeat all sixteen rows without stretching each tile's last
	-- sample. The texture window maps V=0..95 into rows 240..255.
	if batch.word_count+6*10+2>batch.word_capacity then list.submit(batch) end
	batch:texture_window((30<<5)|(30<<15))
	-- The final covered scanline, not the exclusive bottom vertex,
	-- samples row 95. Preserve the phase when downscaling the weave.
	local phase<const> = 95//(near_y-far_y)
	local l0,r0,y0=near_x+1-((near_sc+2048)>>12),near_x+1,near_y
	for i=1,6 do
		local y1<const> = near_y+((far_y-near_y)*i+3)//6
		local r1<const> = near_x+1+((far_x-near_x)*i+3)//6
		local l1<const> = r1-((near_sc+2048+(far_sc-near_sc)*i//6)>>12)
		if y1<224 and y0>0 and y1<y0 then
			quad(batch,l1,r1,y1,l0,r0,y0,u0,u1,(6-i)*16+phase,(7-i)*16+phase,stand_clut,stand_mode)
		end
		l0,r0,y0=l1,r1,y1
	end
	batch:texture_window(0)
end
return {init=init,terrace=terrace,goal_mesh=goal_mesh}
