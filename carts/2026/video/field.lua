local list<const> = require('cartlib/gx/command_list')
local camera<const> = require('video/camera')
local words<const> = require('game/words')
local s16<const> = words.signed16
local gte<const> = require('cartlib/gx/gte')
local quad<const> = require('video/indexed').quad
local gp0<const> = require('cartlib/gx/gp0')
local planes<const> = require('video/stadium_planes')
local atlas<const> = require('cartlib/gx/atlas')
local vram<const> = require('cartlib/gx/vram')
local upload<const> = require('cartlib/gx/upload').packed16
local rom<const> = require('bmsx/assets')

-- A cross-section projects to a horizontal edge. Its half-width is
-- measured at 128 pitch texels from the axis. Screen X is symmetric,
-- so one RTPS supplies both the Y coordinate and the slope of that edge.
local control<const>: *word = gte.control
local data<const>: *word = gte.data
local command<const>: *word = gte.command
local previous_angle,previous_height,previous_focal,previous_bottom
local wall_dx,wall_dy,wall_origin
local strips=0
struct pitch_edge
	y: word
	radius: u16
	v: u16
end
-- Split at the long horizontal markings, the page seam and the arcs.
-- A moving bottom edge can replace the last edge of any band.
local pitch_rows<const> = {0,48,104,152,184,200,216,232,248,256,296,360,432}
local penalty_rows<const> = {0,64,128,192,256,320,384,448}
bss mesh: pitch_edge[14]

-- The cabinet needs no pitch pages, and penalties need just six of eight.
local pages<const>,modes<const> = {},{}
local palette,bank,active_pitch,active_shade

-- Reuse the GP0 mesh while the camera stands still. Only geometry and
-- material are cached, never pixels or framebuffer-relative addresses.
-- Put the painted lines on mesh edges so affine warping stays inside
-- the boxes and halves. Include each page boundary and the outer repeats.
local pitch_edges<const> = {0,128,176,256,288,496,512,544,592,768,800,832,912,960,1024,1280}
local penalty_edges<const> = {0,160,224,256,288,480,512,544,608,768}
local packet_capacity<const> = 13*(16*10+2)
bss pitch_commands: word[packet_capacity]
local ground<const> = list.new(pitch_commands,packet_capacity)
local packet_axis,packet_light,packet_words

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
	previous_bottom=nil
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

-- Work in sixteenths of a pitch texel. Scale the two image axes
-- by four and divide H by four to keep H/Z inside the GTE divider.
local project_ground<const> = function(c,bottom,rows,rim)
	control[gte.control_r11r12]=1024
	control[gte.control_r13r21]=0
	control[gte.control_r22r23]=(-c.cos//32)&65535
	control[gte.control_r31r32]=(c.sin>>3)<<16
	control[gte.control_r33]=0
	control[gte.control_trx]=0
	control[gte.control_try]=0
	control[gte.control_trz]=c.projected_height<<4
	control[gte.control_ofx]=0x8000
	control[gte.control_ofy]=(224<<16)+0x8000
	control[gte.control_h]=c.projected_focal<<2
	data[gte.data_vz0]=0
	local row=#rows
	while rows[row]>=bottom do row=row-1 end
	local v=bottom
	strips=0
	while true do
		data[gte.data_vxy0]=gte.pack_i16_pair(128<<4,(bottom-v)<<4)
		*command=gte.opcode_rtps|gte.command_sf_shift_12
		local xy<const> = data[gte.data_sxy2]
		local edge<const>: *pitch_edge = &mesh[strips]
		local screen_y<const> = s16(xy>>16)
		edge.y=screen_y
		edge.radius=xy&65535
		edge.v=v
		if screen_y<=0 or v==0 then break end
		v=rows[row]
		row=row-1
		strips=strips+1
	end
	local far<const>: *pitch_edge = &mesh[strips]
	if far.y>0 then
		-- 69b0: the wall inherits the last field zoom horizontally,
		-- but steps vertically at the next row's scale.
		local edge<const> = camera.field_edge(c,rim-bottom,rim)
		local scale<const> = c.base+edge*c.slope
		local step<const> = ((0x1000000//scale-1)&255)+1
		local scroll<const> = 0x2c00-((0x2c000000+scale-1)//scale)
		wall_dx,wall_dy=step,words.divu(-1,scale+c.slope)
		wall_origin=(1728<<8)+4*(scroll-63)+10*(step-256)
		far.y=223-edge
	end
end

local build_ground<const> = function(axis,pk)
	ground.word_count=0
	ground.draw_mode=-1
	local stride<const> = pk and 3 or 4
	local edges<const> = pk and penalty_edges or pitch_edges
	for i=1,strips do
		local near<const>: *pitch_edge = &mesh[i-1]
		local far<const>: *pitch_edge = &mesh[i]
		local a<const>,b<const> = near.radius,far.radius
		local row<const> = (far.v>>8)*stride
		local v0<const>,v1<const> = far.v&255,math.min(255,near.v-((far.v>>8)<<8))
		-- GP0 rounds UV to the nearest texel. Project the texel centre
		-- and round to the nearest screen X on both sides of the axis.
		local bias_a<const>,bias_b<const> = (a>>1)+64,(b>>1)+64
		local u=axis-((166*128+bias_b+b-1)//b)
		local stop<const> = axis+((154*128-bias_b+b-1)//b)
		local l0,l1=166+((u-axis)*a+bias_a)//128,166+((u-axis)*b+bias_b)//128
		local column=1
		while edges[column]<=u do column=column+1 end
		while u<stop do
			local right<const> = math.min(stop,edges[column])
			column=column+1
			local r0<const>,r1<const> = 166+((right-axis)*a+bias_a)//128,166+((right-axis)*b+bias_b)//128
			-- Keep the original affine quad across both right-hand repeats.
			-- Splitting it at 1088 changes the interpolated texels.
			if u>=1024 then
				ground:texture_window(0x18)
				quad(ground,l1,r1,far.y,l0,r0,near.y,u-1024,math.min(255,right-1024),
					v0,v1,bank,modes[row])
				ground:texture_window(0)
			else
				local page<const> = u<0 and 0 or u>>8
				local base<const> = u<0 and -64 or page<<8
				quad(ground,l1,r1,far.y,l0,r0,near.y,u-base,math.min(255,right-base),
					v0,v1,bank,modes[row+page])
			end
			u=right;l0,l1=r0,r1
		end
	end
	packet_words=ground.word_count
end

local draw<const> = function(match,batch,pk,light)
	local c<const>,rim<const> = match.tracking,pk and 496 or 432
	if not previous_angle then planes.init() end
	local shade<const> = (pk or match.round==1) and 0 or match.turf+1
	if active_pitch~=pk or active_shade~=shade then select_pitch(pk,shade) end
	local bottom<const> = rim-match.scroll_y
	if previous_angle~=c.projected_angle or previous_height~=c.projected_height or previous_focal~=c.projected_focal or previous_bottom~=bottom then
		project_ground(c,bottom,pk and penalty_rows or pitch_rows,rim)
		packet_axis=nil
		previous_angle,previous_height,previous_focal,previous_bottom=c.projected_angle,c.projected_height,c.projected_focal,bottom
	end
	local axis<const> = (pk and 256 or 384)+165-match.scroll_x
	if axis~=packet_axis or light~=packet_light then
		build_ground(axis,pk)
		packet_axis,packet_light=axis,light
	end
	list.submit(batch)
	ground.word_count=packet_words
	list.submit(ground)
	batch.draw_mode=ground.draw_mode
	local rim_edge<const>: *pitch_edge = &mesh[strips]
	if rim_edge.y>0 then
		planes.terrace(batch,match,pk,rim_edge.y,wall_dx,wall_dy,wall_origin-(match.scroll_x<<8))
	end
end
return {draw=draw,release=release}
