local ref_kit<const> = require('content/referee_poses')
local field_kit<const> = require('content/footballer_poses')
local ball_flags<const> = require('rules/ball_flags')
local atlas<const> = require('cartlib/gx/atlas')
local gp0<const> = require('cartlib/gx/gp0')
local list<const> = require('cartlib/gx/command_list')
local gpu<const> = require('cartlib/gx/gpu')
local camera<const> = require('video/camera')
local title<const> = require('video/title')
local result_screen<const> = require('video/full_time')
local card<const> = require('video/result_card')
local film<const> = require('video/ending_film')
local credits_scene<const> = require('video/staff_roll')
local shootout<const> = require('video/penalties')
local scoreboard<const> = require('video/scoreboard')
local stadium<const> = require('video/stadium')
local goal_mesh<const> = require('video/stadium_planes').goal_mesh
local art<const> = require('video/indexed')
local special<const> = require('video/special_shot')
local piet_art<const> = require('video/piet')
local rom<const> = require('bmsx/assets')
local ball_spin<const>: *u8 = rom.bin_ic_ball_spin_addr
local stretcher<const>: *u16 = rom.bin_ic_stretcher_addr
local order<const>,depth<const>,xs<const>,ys<const>,scales<const> = {},{},{},{},{}

local field<const> = require('video/field')
local bound_match,bound_revision

-- The penalty palette adds up to 228 to every channel, including FIX
-- and the HUD. Unlike the team selection fade, highlights saturate at 255.
local whiteout<const> = function(batch,level)
	if batch.word_count+4>batch.word_capacity then list.submit(batch) end
	batch:mode(gp0.draw_mode_blend_add)
	batch:semitransparent_rect(0,0,320,224,(level*228//8)*0x010101)
end

-- The World owns the page clear, command storage, fence and flip. Only
-- the inner 224 lines accept field and cabinet graphics.
-- 807c/18520: shadows are emitted before the depth-sorted sprites.
-- A negative LOD makes the F3 zoom byte zero (full size).
local shadow<const> = function(batch,game,x,y,z,scale,sx,sy)
	local lod<const> = scale<=0x20000 and -1 or (scale<=0x40000 and 0 or 1)
	if z~=0 then scale,sx,sy=camera.project(game,x,y,0) end
	local unit<const> = lod<0 and 256 or math.min(256,((scale>>lod)+1023)//1024)
	art.draw(batch,0x9e+lod,0,160-sx,240-sy,unit,unit)
	return lod
end

local draw<const> = function(component,batch)
	local game<const> = component.owner.current
	gpu.draw_target(gp0.pair16(batch.target_x,batch.target_y+8),320|(224<<16))
	if game==component.owner then
		if bound_match then
			field.release()
			film.release();credits_scene.release()
			bound_match=nil
		end
		art.lighting(128);title.draw(batch,game);return
	end
	-- The cabinet atlases do not share graphics with the match.
	if not bound_match then atlas.release_cached() end
	if bound_match~=game.id or bound_revision~=game.roster_revision then
		art.bind_teams(game);bound_match=game.id;bound_revision=game.roster_revision
	end
	art.cycle(game.chroma)
	local f<const> = game.result
	local scene<const> = f and f.director.current_id
	local g<const> = game.special
	-- e6aa: dim the frozen pitch one eighth every three turns after
	-- the referee appears. The referee and watch stay at full light.
	local level<const> = f and f.portrait>=0 and 128-16*math.min(3,(f.age-32)//3) or 128
	local light<const> = g and g.light or level
	art.lighting(light)
	local hud_tint<const> = level==128 and 0xffffffff or 0xff000000|(level*0x020202)
	if scene=='game_over' or scene=='attract' then
		film.release();credits_scene.release();art.lighting(128)
		result_screen.stadium(batch,game.score);return
	end
	if scene=='credits_roll' then
		if f.age>=19 and f.field_light>0 then
			local level<const> = f.field_light<<4
			art.lighting(level)
			field.draw(game,batch,false)
			film.draw(batch,game,f,level)
		end
		if f.credit_light>0 then credits_scene.draw(batch,game,f) end
		return
	end
	if scene=='qualified' and f.reveal==224 or scene=='opponent_select' or scene=='champion' then
		card.draw(batch,game);return
	end
	if game.shootout then
		field.draw(game,batch,true);shootout.draw(batch,game,hud_tint);scoreboard.draw(batch,game,hud_tint)
		if f then result_screen.on_pitch(batch,f) end
		if game.whiteout>0 then whiteout(batch,game.whiteout) end
		return
	end
	if g and g.light==0 then
		art.lighting(128);special.draw(batch,g);scoreboard.draw(batch,game);return
	end
	field.draw(game,batch,false)
	if game.tick<0 then
		scoreboard.draw(batch,game);return
	end
	local b<const> = game.ball
	local bx,by,bs,bcol,brow,ball_lod
	if not b.parked then
		bx,by=b.x//65536,b.y//65536
		local z<const> = b.z//65536
		bs,bcol,brow=camera.project(game,bx,by,z)
		if bs>0 and bs<=0x80000 then
			ball_lod=shadow(batch,game,bx,by,z,bs,bcol,brow)
		end
	end
	stadium.boards(game,batch);stadium.bench(game,batch)
	local posts<const>,variant<const> = stadium.posts,stadium.project_goals(game)
	local count=0
	-- 2f7a's painter order: far actors first. Sort the visible set in place,
	-- including the ball at ground depth even while its projected anchor rises.
	local holder<const>,impact<const> = game.owner,game.impact
	local split<const> = holder and holder.is_goalkeeper and holder.layer4~=0 and ((holder.facing>>5)&7)~=2
	local staff<const> = game.goal_line
	local flags<const>,last_flag<const> = game.flags,28+game.flags.count
	local props<const>,last_staff<const> = game.field_effects,last_flag+staff.count
	local piet<const> = game.piet
	local last_effect<const> = last_staff+props.visible
	local medics<const> = game.medics
	local arriving<const> = piet.player and piet.cel~=0
	for i=1,last_effect+(medics and 3 or arriving and 1 or 0) do
		local scale,sx,sy,y
		if i<=22 then
			local a<const> = game.players[i]
			if a.sent_off or a.held_by or (g and a==g.actor and g.graphic~=0 and not g.aura) then goto next_entity end
			-- 134c2/13512 submit the keeper's ground shadow via 134d8
			-- even at the bottom of a bounce. 30f0 precedes the sorted
			-- bodies, so their pose and screen clipping do not own it.
			if (a.draw_z>0 and not a.shadowless) or (a==impact and not a.squeeze) then
				local floor_sc<const>,floor_x<const>,floor_y<const> = camera.project(game,a.air_x or a.x,a.y,0)
				local shadow_unit<const> = 256-math.max(0,(0x40000-floor_sc)//1024)
				art.draw(batch,field_kit.ground_shadow,0,160-floor_x,240-floor_y,shadow_unit,shadow_unit)
			end
			scale,sx,sy,y=a.scale,a.screen_x,a.screen_y,a.y
		elseif i==23 then
			if not ball_lod then goto next_entity end
			y,scale,sx,sy=by,bs,bcol,brow
		elseif i==27 or i==28 then
			local p<const> = posts[i-26]
			if not p.visible then goto next_entity end
			scale,sx,sy,y=p.scale,160-p.x,240-p.y,p.depth
		elseif i>last_effect and medics then
			local medic<const> = medics[i-last_effect]
			y=medic.y
			if medic.graphic then
				scale,sx,sy=camera.project(game,medic.x,y,0)
				if scale<=0 or sx< -208 or sx>=192 or sy< -88 or sy>=248 then goto next_entity end
			elseif medic.visible then scale,sx,sy=medic.scale,medic.sx,medic.sy
			else goto next_entity end
		elseif i>last_effect then
			y=piet.y;scale,sx,sy=camera.project(game,piet.x,y,0)
		elseif i>last_staff then
			local p<const> = props.draws[i-last_staff]
			y=p.draw_y;scale,sx,sy=camera.project(game,p.draw_x,y,p.draw_z)
			if p.draw_kit and scale>0 and scale<=0x80000 then
				shadow(batch,game,p.draw_x,y,p.draw_z,scale,sx,sy)
			end
		elseif i>last_flag then
			local a<const> = staff[staff.order[i-last_flag]]
			scale,sx,sy,y=a.scale,a.sx,a.sy,a.y
		elseif i>28 then
			local flag<const> = flags.visible[i-28]
			scale,sx,sy,y=flag.scale,flag.sx,flag.sy,flag.y
		elseif i==26 then
			if game.net.graphic==0 then goto next_entity end
			y=0xb00;scale,sx,sy=camera.project(game,game.net.draw_x,y,0)
		elseif i==25 then
			if not split then goto next_entity end
			scale,sx,sy,y=holder.scale,holder.screen_x,holder.screen_y,holder.y-1
		else
			y=game.referee.y//65536;scale,sx,sy=camera.project(game,game.referee.x//65536,y,0)
		end
		if (i==27 or i==28) or (scale>0 and sx>=-224 and sx<224 and sy>=-128 and sy<256) or (i>last_effect and medics) then
			xs[i],ys[i],scales[i],depth[i]=160-sx,240-sy,scale,y
			local j=count+1
			while j>1 and depth[order[j-1]]<y do order[j]=order[j-1];j=j-1 end
			order[j]=i;count=count+1
		end
		::next_entity::
	end
	for j=1,count do
		local i<const> = order[j]
		if i==27 or i==28 then
			stadium.draw_post(batch,variant,posts[i-26])
			goto next_draw
		end
		local torn_kit<const> = i<=22 and game.players[i].is_goalkeeper and game.players[i]:has_tag('torn_kit')
		local sc=scales[i]
		local x<const>,y<const> = xs[i],ys[i]
		local lod=0
		if i==24 then
			if sc<=0x20000 then lod=0xbb;sc=sc*2 end
		elseif i==23 then sc=ball_lod<0 and 0x40000 or (sc>>ball_lod)
		elseif i>last_staff and i<=last_effect and props.draws[i-last_staff].draw_kit and sc<0x20000 then lod=0x6e6;sc=sc*2
		elseif i<23 and i~=11 and i~=22 and not (i<=22 and game.players[i].throw_strip) and sc<0x20000 then lod=0x6e6;sc=sc*2 end
		local unit<const> = 256-math.max(0,(0x40000-sc)//1024)
		if i>last_effect and medics then
			local medic<const> = medics[i-last_effect]
			if medic.graphic then art.draw(batch,medic.graphic,0,x,y,unit,unit,medics.mirror)
			else
				-- 230b8: only the second of the five layers wears the patient's kit.
				for layer=80,0,-20 do
					local graphic<const> = stretcher[layer+medic.pose]
					if graphic~=0xffff then
						art.draw(batch,graphic,layer==60 and medics.kit<<1 or 0,x,y,unit,unit,medics.mirror)
					end
				end
			end
		elseif i>last_effect then
			piet_art.draw(batch,piet,x,y,unit)
		elseif i>last_staff then
			local prop<const> = props.draws[i-last_staff]
			art.draw(batch,prop.graphic+lod,prop.draw_kit and 2*prop.draw_kit or 0,x,y,unit,unit)
		elseif i>last_flag then
			local a<const> = staff[staff.order[i-last_flag]]
			if a.double then art.draw(batch,a.pose+6,a.kit*2,x,y,unit,unit,a.mirror) end
			art.draw(batch,a.pose,a.kit*2,a.double and x-a.offset or x,y,unit,unit,a.mirror)
		elseif i>28 then
			art.draw(batch,flags.visible[i-28].pose,0,x,y,unit,unit)
		elseif i==24 then
			local official<const> = game.referee
			local facing_octant<const> = (official.facing+16)>>5&7
			if official.appearance=='whistle' or official.appearance=='gesture' then
				local n<const> = official.appearance=='whistle' and facing_octant or (official.facing==192 and 3 or 0)
				art.draw(batch,(official.appearance=='whistle' and ref_kit.whistle_body or ref_kit.gesture_body)+n+lod,0,x,y,unit,unit)
				art.draw(batch,official.pose+n+lod,0,x,y,unit,unit)
			elseif official.appearance=='sidestep' then art.draw(batch,official.pose+lod,0,x,y,unit,unit,official.facing==128)
			elseif official.appearance=='card' then
				local n<const> = official.facing==192 and 4 or 0
				local ink<const> = (game.set_piece.red and 0x165 or 0x164)-0x18
				art.draw(batch,ref_kit.card_body+n+lod,ink,x,y,unit,unit)
				art.draw(batch,official.pose+n+lod,ink,x,y,unit,unit)
			elseif official.appearance=='point' then
				local n<const> = official.facing==192 and 3 or 0
				art.draw(batch,ref_kit.pointing_body+n+lod,0,x,y,unit,unit,official.mirror)
				art.draw(batch,official.pose+n+lod,0,x,y,unit,unit)
			elseif official.appearance=='running' then art.draw(batch,ref_kit.run+((official.cycle>>2)<<3)+facing_octant+lod,0,x,y,unit,unit)
			else
				art.draw(batch,ref_kit.standing+facing_octant+lod,0,x,y,unit,unit)
			end
		elseif i==26 then art.draw(batch,game.net.graphic,0,x,y,unit,unit,game.net.mirror)
		elseif i<=22 and (impact==game.players[i] or torn_kit) then
			local a<const> = game.players[i]
			local kit<const> = 2*a.kit
			if a.squeeze then
				art.draw(batch,a.graphic,kit,x,y,unit,math.max(1,unit-a.squeeze))
				local u<const> = 256-math.min(255,((256-unit)*a.dust)>>8)
				art.draw(batch,a.layer2,0,x,y,u,u)
			elseif torn_kit then
				art.draw(batch,a.graphic,kit,x,y,unit,unit);art.draw(batch,a.layer2,0,x,y,unit,unit)
				if a.layer3~=0 then
					local u<const> = 256-math.min(255,((256-unit)*a.dust3)>>8)
					art.draw(batch,a.layer3,0,x,y,u,u)
				end
			else
				if a.layer3~=0 then art.draw(batch,a.layer3,kit,x,y,unit,unit) end
				art.draw(batch,a.graphic,kit,x,y,unit,unit)
				if a.layer2~=0 then art.draw(batch,a.layer2,0,x,y,unit,unit) end
			end
		elseif i==25 then art.draw(batch,holder.graphic,0,x,y,unit,unit)
		elseif i==23 then
			local frame<const> = ((b.heading>>3)&28)+((b.spin>>4)&3)
			local base<const> = 0x40+17*ball_lod
			if b.flags&ball_flags.powered~=0 then
				local turn<const> = ((b.heading+64)&128)~=0
				local spin<const> = b.spin>>4
				local hyper<const> = b.flags&ball_flags.hyper~=0
				if hyper then art.draw(batch,0x85+(ball_lod+1)*8+(spin&3)+(turn and 4 or 0),0,x,y,unit,unit) end
				art.draw(batch,0x73+(ball_lod+1)*6+((turn and -spin or spin)&65535)%6,hyper and 2 or 0,x,y,unit,unit)
			else art.draw(batch,base+ball_spin[frame],0,x,y,unit,unit) end
		else
			local a<const> = game.players[i]
			local plain<const> = a.plain
			if (not split or a~=holder) and a.graphic+lod<0x1721 then
				art.draw(batch,a.graphic+lod,plain&1==0 and (a.kit<<1) or 0,x,y,unit,unit)
			end
			if a.pair_graphic then art.draw(batch,a.pair_graphic+lod,a.pair_kit<<1,x,y,unit,unit) end
			if a.layer2~=0 then
				art.draw(batch,a.layer2+lod,plain&2==0 and (a.kit<<1) or 0,x,y,unit,unit)
			end
			if a.prop then art.draw(batch,a.prop,a.kit<<1,x,y,unit,unit,a.prop_mirror) end
			if a.layer3~=0 then art.draw(batch,a.layer3+lod,plain&4==0 and (a.kit<<1) or 0,x,y,unit,unit) end
			if (i==11 or i==22) and a.layer4~=0 then art.draw(batch,a.layer4,a.kit<<1,x,y,unit,unit) end
		end
		::next_draw::
	end
	goal_mesh(batch,variant,posts)
	-- da12 uses the pitch side, the permanent member bit and the
	-- physical port. A change of possession does not swap 1P and 2P.
	if not piet.player and not game:has_tag('await_kickoff') and (not g or g.hud) then
		for port=0,1 do
			local a<const> = game.cup.pads[port].actor
			if a and not a.held_by and a.scale>0 then
				local lift<const> = ((a.scale>>3)*0xc0)>>16
				art.draw(batch,0x11e5+port+4*a.side+(a.captain and 8 or 0),0,160-a.screen_x,240-a.screen_y-lift,256,256)
			end
		end
	end
	if g then art.lighting(128);special.draw(batch,g) end
	scoreboard.draw(batch,game,hud_tint)
	if f then
		if scene=='qualified' then card.draw(batch,game)
		else result_screen.on_pitch(batch,f) end
		if game.whiteout>0 then whiteout(batch,game.whiteout) end
	end
end
return {init=art.init,draw=draw}
