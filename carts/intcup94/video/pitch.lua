local gpu<const> = require('cartlib/gx/gpu')
local list<const> = require('cartlib/gx/command_list')
local camera<const> = require('video/camera')
local title<const> = require('video/title')
local finish<const> = require('game/full_time')
local result_screen<const> = require('video/full_time')
local card<const> = require('video/result_card')
local credits_scene<const> = require('video/staff_roll')
local shootout<const> = require('video/penalties')
local scoreboard<const> = require('video/scoreboard')
local stadium<const> = require('video/stadium')
local art<const> = require('video/indexed')
bss pitch_packets: word[3072]
local rom<const> = require('cartlib/rom_dir')
local ball_spin<const>: *u8 = rom.resource('ic_animation').addr
local batch<const> = list.new(&pitch_packets[0],3072)
local order<const>,depth<const>,xs<const>,ys<const>,scales<const> = {},{},{},{},{}

-- Only a change of camera depth changes row projection; horizontal pans
-- reuse it. All band data are fixed words, independent of atlas size.
bss row_scales: word[65]
bss row_lines: word[65]
bss visible_bands: word[64]
bss band_radius: word[64]
local projected_y,projected_lens,projected_pk,band_count,bound_teams

local turf<const> = function(m,pk)
	art.select_pitch(pk,(pk or m.round==1) and 0 or m.turf+1)
	local rows<const>,stride<const> = pk and 64 or 52,pk and 3 or 5
	local lens<const> = m.tracking.projected_angle|(m.tracking.projected_focal<<8)
	if m.scroll_y~=projected_y or lens~=projected_lens or pk~=projected_pk then
		projected_pk=pk
		projected_y,projected_lens=m.scroll_y,lens;band_count=0
		for j=0,rows do
			local sc<const>,line<const> = camera.ground_row(m,j*8,rows*8)
			row_scales[j]=sc;row_lines[j]=line
			if j>0 and sc>0 and row_scales[j-1]>0 and line>0 and row_lines[j-1]<224 and line>row_lines[j-1] then
				visible_bands[band_count]=j-1;band_count=band_count+1
				band_radius[j-1]=1+(160<<16)//math.min(sc,row_scales[j-1])
			end
		end
	end
	local mid<const> = (pk and 416 or 544)-m.scroll_x
	for n=0,band_count-1 do
		local j<const> = visible_bands[n]
		local prev<const>,below<const> = row_scales[j],row_scales[j+1]
		local top<const>,bottom<const> = row_lines[j],row_lines[j+1]
		local first<const> = math.max(0,(mid-band_radius[j])//128)
		local last<const> = math.min(pk and 5 or 8,(mid+band_radius[j])//128)
		local right=first*128-mid
		local x0,x2=160+(right*prev)//65536,160+(right*below)//65536
		local v<const> = (j*8)&255
		for i=first,last do
			right=right+128
			local x1<const>,x3<const> = 160+(right*prev)//65536,160+(right*below)//65536
			if (x1>0 or x3>0) and (x0<320 or x2<320) then
				local u<const> = (i&1)<<7
				art.ground(batch,((j>>5)*stride)+(i>>1),x0,x1,top,x2,x3,bottom,u,u+127,v,v+7)
			end
			x0,x2=x1,x3
		end
	end
end

local present<const> = function(m,target)
	local viewport<const> = target+(8<<16)
	gpu.draw_target(viewport,320|(224<<16))
	list.begin(batch,0,viewport)
	if m.phase<0 then
		art.lighting(false);title.draw(batch,m);art.submit(batch);return
	end
	if bound_teams~=m.teams then
		art.bind_teams(m.cup.home,m.teams[1].id,m.cup.member);bound_teams=m.teams
	end
	local f<const> = m.result
	art.lighting(f and f.portrait>=0)
	if f and (f.scene==finish.game_over or f.scene==finish.attract) then
		art.lighting(false)
		result_screen.stadium(batch,m.score);art.submit(batch);return
	end
	if f and f.scene==finish.credits_roll then
		batch:rect(0,0,320,224,0xff000000)
		turf(m,false);credits_scene.draw(batch,f);art.submit(batch);return
	end
	if f and (f.scene==finish.qualified and f.age>=65 or f.scene==finish.opponent_select or f.scene==finish.champion) then
		card.draw(batch,m);art.submit(batch);return
	end
	batch:rect(0,0,320,224,0xff15252b)
	if m.shootout and not (f.scene==finish.qualified and f.age>=65) then
		turf(m,true);shootout.draw(batch,m);scoreboard.draw(batch,m)
		if f.portrait>=0 then result_screen.on_pitch(batch,f) end
		art.submit(batch);return
	end
	turf(m,false)
	if m.tick<0 then
		scoreboard.draw(batch,m);art.submit(batch);return
	end
	stadium.boards(m,batch);stadium.bench(m,batch);stadium.posts(m,batch)
	local b<const> = m.ball
	local count=0
	-- 2f7a's painter order: far actors first. Sort the visible set in place,
	-- including the ball at ground depth even while its projected anchor rises.
	local holder<const> = m.owner
	local split<const> = holder and holder.slot==10 and holder.layer4~=0 and ((holder.facing>>5)&7)~=2
	local staff<const> = m.goal_line
	for i=1,26+staff.count do
		local scale,sx,sy,y
		if i<=22 then
			local a<const> = m.players[i]
			scale,sx,sy,y=a.scale,a.screen_x,a.screen_y,a.y
		elseif i==23 then
			if b.parked then goto next_entity end
			y=b.y//65536;scale,sx,sy=camera.project(m,b.x//65536,y,b.z//65536)
		elseif i>26 then
			local a<const> = staff[staff.order[i-26]]
			scale,sx,sy,y=a.scale,a.sx,a.sy,a.y
		elseif i==26 then
			if m.net.graphic==0 then goto next_entity end
			y=0xb00;scale,sx,sy=camera.project(m,m.net.draw_x,y,0)
		elseif i==25 then
			if not split then goto next_entity end
			scale,sx,sy,y=holder.scale,holder.screen_x,holder.screen_y,holder.y-1
		else
			y=m.ref.y//65536;scale,sx,sy=camera.project(m,m.ref.x//65536,y,0)
		end
		if scale>0 and sx>=-224 and sx<224 and sy>=-128 and sy<256 then
			xs[i],ys[i],scales[i],depth[i]=160-sx,240-sy,scale,y
			local j=count+1
			while j>1 and depth[order[j-1]]<y do order[j]=order[j-1];j=j-1 end
			order[j]=i;count=count+1
		end
		::next_entity::
	end
	for j=1,count do
		local i<const> = order[j]
		local sc=scales[i]
		local x<const>,y<const> = xs[i],ys[i]
		local lod=0
		if i==24 then
			if sc<=0x20000 then lod=0xbb;sc=sc*2 end
		elseif i<27 and i~=11 and i~=22 and i~=25 and not (i<=22 and m.players[i].throw_pose) and sc<0x20000 then lod=0x6e6;sc=sc*2 end
		local unit<const> = 256-math.max(0,(0x40000-sc)//1024)
		if i>26 then
			local a<const> = staff[staff.order[i-26]]
			if a.double then art.draw(batch,a.pose+6,a.kit*2,x,y,unit,unit,a.mirror) end
			art.draw(batch,a.pose,a.kit*2,a.double and x-a.offset or x,y,unit,unit,a.mirror)
		elseif i==24 then
			local r<const> = m.ref
			local oct<const> = (r.facing+16)>>5&7
			if r.mode==2 or r.mode==3 then
				local n<const> = r.mode==2 and oct or (r.facing==192 and 3 or 0)
				art.draw(batch,(r.mode==2 and 0x1209 or 0x12ae)+n+lod,0,x,y,unit,unit)
				art.draw(batch,r.pose+n+lod,0,x,y,unit,unit)
			elseif r.mode>=4 and r.mode<=6 then art.draw(batch,r.pose+lod,0,x,y,unit,unit,r.facing==128)
			elseif r.mode==11 then
				local n<const> = r.facing==192 and 3 or 0
				art.draw(batch,0x12a8+n+lod,0,x,y,unit,unit,r.mirror)
				art.draw(batch,r.pose+n+lod,0,x,y,unit,unit)
			elseif r.mode==8 or r.mode==9 then art.draw(batch,0x1211+((r.cycle>>2)<<3)+oct+lod,0,x,y,unit,unit)
			else
				art.draw(batch,0x1209+oct+lod,0,x,y,unit,unit)
				art.draw(batch,0x1201+oct+lod,0,x,y,unit,unit)
				art.draw(batch,0x11f9+oct+lod,0,x,y,unit,unit)
			end
		elseif i==26 then art.draw(batch,m.net.graphic,0,x,y,unit,unit,m.net.mirror)
		elseif i==25 then art.draw(batch,holder.graphic,0,x,y,unit,unit)
		elseif i==23 then
			local frame<const> = ((b.heading>>3)&28)+((b.spin>>4)&3)
			local base<const> = (lod~=0 and 0x2f or 0x40)
			art.draw(batch,base+ball_spin[frame],0,x,y,unit,unit)
		else
			local a<const> = m.players[i]
			if a.draw_z>0 then
				local floor_sc<const>,floor_x<const>,floor_y<const> = camera.project(m,a.x,a.y,0)
				local shadow_unit<const> = 256-math.max(0,(0x40000-floor_sc)//1024)
				art.draw(batch,0x154c,0,160-floor_x,240-floor_y,shadow_unit,shadow_unit)
			end
			local plain<const> = a.plain
			if (not split or a~=holder) and a.graphic+lod<0x1721 then art.draw(batch,a.graphic+lod,plain&1==0 and (a.kit<<1) or 0,x,y,unit,unit) end
			if a.layer2~=0 then art.draw(batch,a.layer2+lod,plain&2==0 and (a.kit<<1) or 0,x,y,unit,unit) end
			if a.prop then art.draw(batch,a.prop,a.kit<<1,x,y,unit,unit,a.prop_mirror) end
			if a.layer3~=0 then art.draw(batch,a.layer3+lod,plain&4==0 and (a.kit<<1) or 0,x,y,unit,unit) end
			if (i==11 or i==22) and a.layer4~=0 then art.draw(batch,a.layer4,a.kit<<1,x,y,unit,unit) end
		end
	end
	-- d730..da34: screen-space 1P marker, anchored to the selected player.
	local a<const> = m.selected
	local sc<const>,sx<const>,sy<const> = a.scale,a.screen_x,a.screen_y
	if sc>0 and m.phase~=0 and m.phase~=2 then
		local lift<const> = ((sc>>3)*0xc0)>>16
		art.draw(batch,0x11ed,0,160-sx,240-sy-lift,256,256)
	end
	scoreboard.draw(batch,m)
	if f then
		if f.scene==finish.qualified then card.draw(batch,m)
		else result_screen.on_pitch(batch,f) end
	end
	art.submit(batch)
end
return {init=art.init,present=present}
