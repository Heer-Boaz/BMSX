local ref_kit<const> = require('content/referee_poses')
local field_kit<const> = require('content/footballer_poses')
local ball_flags<const> = require('rules/ball_flags')
local camera<const> = require('video/camera')
local stadium<const> = require('video/stadium')
local piet_art<const> = require('video/piet')
local rom<const> = require('bmsx/assets')
local ball_spin<const>: *u8 = rom.bin_ic_ball_spin_addr
local stretcher<const>: *u16 = rom.bin_ic_stretcher_addr
local order<const>,depth<const>,xs<const>,ys<const>,scales<const> = {},{},{},{},{}

-- 807C: only the ball shadow selects one of three sizes.
-- A negative LOD makes the F3 zoom byte zero (full size).
local ball_shadow<const> = function(emit,batch,game,x,y,z,scale,sx,sy)
	local lod<const> = scale<=0x20000 and -1 or (scale<=0x40000 and 0 or 1)
	if z~=0 then scale,sx,sy=camera.project(game,x,y,0) end
	local unit<const> = lod<0 and 256 or math.min(256,((scale>>lod)+1023) >>> 10)
	emit(batch,0x9e+lod,0,160-sx,240-sy,unit,unit)
	return lod
end

local compose<const> = function(game,batch,emit)
	local g<const> = game.special
	local b<const> = game.ball
	local bx,by,bs,bcol,brow,ball_lod
	if not b.parked then
		bx,by=b.x >>> 16,b.y >>> 16
		local z<const> = b.z >>> 16
		bs,bcol,brow=camera.project(game,bx,by,z)
		if bs>0 and bs<=0x80000 then
			ball_lod=ball_shadow(emit,batch,game,bx,by,z,bs,bcol,brow)
		end
	end
	stadium.boards(game,batch,emit);stadium.bench(game,batch,emit)
	local posts<const>,variant<const> = stadium.posts,stadium.project_goals(game)
	local count=0
	-- 2f7a's painter order: far actors first. Sort the visible set in place,
	-- including the ball at ground depth even while its projected anchor rises.
	local holder<const>,impact<const> = game.owner,game.impact
	local split<const> = holder and holder.is_goalkeeper and holder.layer4~=0 and ((holder.facing>>5)&7)~=2
	local staff<const> = game.goal_line
	local flags<const>,last_flag<const> = game.flags,27+game.flags.count
	local props<const>,last_staff<const> = game.field_effects,last_flag+staff.count
	local piet<const> = game.piet
	local last_effect<const> = last_staff+props.visible
	local medics<const> = game.medics
	local invader<const> = game.invader
	local arriving<const> = piet.player and piet.cel~=0
	for i=1,last_effect+(medics and 3 or (invader or arriving) and 1 or 0) do
		local scale,sx,sy,y
		if i<=22 then
			local a<const> = game.players[i]
			if a.sent_off or a.held_by or (g and a==g.actor and g.graphic~=0 and not g.aura) then goto next_entity end
			-- 134c2/13512 submit the keeper's ground shadow via 134d8
			-- even at the bottom of a bounce. 30f0 precedes the sorted
			-- bodies, so their pose and screen clipping do not own it.
			if a.shadow_y or (a.draw_z>0 and not a.shadowless) or (a==impact and not a.squeeze) then
				local floor_sc<const>,floor_x<const>,floor_y<const> = camera.project(game,a.air_x or a.x,a.shadow_y or a.y,0)
				local shadow_unit<const> = 256-math.max(0,(0x40000-floor_sc) >>> 10)
				emit(batch,field_kit.ground_shadow,0,160-floor_x,240-floor_y,shadow_unit,shadow_unit)
			end
			scale,sx,sy,y=a.scale,a.screen_x,a.screen_y,a.air_y or a.y
		elseif i==23 then
			if not ball_lod then goto next_entity end
			y,scale,sx,sy=by,bs,bcol,brow
		elseif i==26 or i==27 then
			local p<const> = posts[i-25]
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
		elseif i>last_effect and invader then
			if not invader.graphic then goto next_entity end
			y=invader.y;scale,sx,sy=camera.project(game,invader.x,y,0)
		elseif i>last_effect then
			y=piet.y;scale,sx,sy=camera.project(game,piet.x,y,0)
		elseif i>last_staff then
			local p<const> = props.draws[i-last_staff]
			y=p.draw_y;scale,sx,sy=camera.project(game,p.draw_x,y,p.draw_z)
			-- 18544: the flying boot always projects shadow 9E at ground level.
			if p.draw_shadow then
				local ground<const>,gx<const>,gy<const> = camera.project(game,p.draw_x,y,0)
				local size<const> = 256-math.max(0,(0x40000-ground) >>> 10)
				emit(batch,0x9e,0,160-gx,240-gy,size,size)
			end
		elseif i>last_flag then
			local a<const> = staff[staff.order[i-last_flag]]
			scale,sx,sy,y=a.scale,a.sx,a.sy,a.y
		elseif i>27 then
			local flag<const> = flags.visible[i-27]
			scale,sx,sy,y=flag.scale,flag.sx,flag.sy,flag.y
		elseif i==25 then
			if not split then goto next_entity end
			scale,sx,sy,y=holder.scale,holder.screen_x,holder.screen_y,holder.y-1
		else
			local official<const> = game.referee
			y=official.y >>> 16;scale,sx,sy=camera.project(game,official.x >>> 16,y,0)
			-- 20E28/20EDA: ordinary gait. 21266 allows a wider sideways
			-- fall than the spins and layered poses at 21380/2147E.
			local pose<const> = official.appearance
			local width<const> = (pose=='standing' or pose=='running' or (pose=='surprise' and official.pose==0)) and 192
				or (pose=='sidestep' or pose=='surprise') and 240 or 208
			if scale<=0 or sx< -width or sx>=width or sy< -64 or sy>=240 then goto next_entity end
		end
		if i==24 or i==26 or i==27 or (scale>0 and sx>=-224 and sx<224 and sy>=-128 and sy<256) or (i>last_effect and medics) then
			xs[i],ys[i],scales[i],depth[i]=160-sx,240-sy,scale,y
			local j=count+1
			while j>1 and depth[order[j-1]]<y do order[j]=order[j-1];j=j-1 end
			order[j]=i;count=count+1
		end
		::next_entity::
	end
	for j=1,count do
		local i<const> = order[j]
		if i==26 or i==27 then
			stadium.draw_post(batch,variant,posts[i-25],emit)
			goto next_draw
		end
		local torn_kit<const> = i<=22 and game.players[i].is_goalkeeper and game.players[i]:has_tag('torn_kit')
		local sc=scales[i]
		local x<const>,y<const> = xs[i],ys[i]
		local lod=0
		if i==24 then
			if sc<=0x20000 then lod=0xbb;sc=sc*2 end
		elseif i==23 then sc=ball_lod<0 and 0x40000 or (sc>>ball_lod)
		elseif i<23 and i~=11 and i~=22 and sc<=0x20000 then
			local player<const> = game.players[i]
			-- C704 uses the distant strip at equality only for the standing triplet.
			if not player.throw_strip and (sc<0x20000 or
				(player.graphic>=field_kit.standing and player.graphic<field_kit.run)) then
				lod=0x6e6;sc=sc*2
			end
		end
		local unit<const> = 256-math.max(0,(0x40000-sc) >>> 10)
		if i>last_effect and medics then
			local medic<const> = medics[i-last_effect]
			if medic.graphic then emit(batch,medic.graphic,0,x,y,unit,unit,medics.mirror)
			else
				-- 230b8: only the second of the five layers wears the patient's kit.
				for layer=80,0,-20 do
					local graphic<const> = stretcher[layer+medic.pose]
					if graphic~=0xffff then
						emit(batch,graphic,layer==60 and medics.kit<<1 or 0,x,y,unit,unit,medics.mirror)
					end
				end
			end
		elseif i>last_effect and invader then
			emit(batch,invader.graphic,0,x,y,unit,unit,invader.direction<0)
		elseif i>last_effect then
			piet_art.draw(batch,piet,x,y,unit)
		elseif i>last_staff then
			local prop<const> = props.draws[i-last_staff]
			emit(batch,prop.graphic,0,x,y,unit,unit,prop.mirror)
		elseif i>last_flag then
			local a<const> = staff[staff.order[i-last_flag]]
			if a.double then emit(batch,a.pose+6,a.kit*2,x,y,unit,unit,a.mirror) end
			emit(batch,a.pose,a.kit*2,a.double and x-a.offset or x,y,unit,unit,a.mirror)
		elseif i>27 then
			emit(batch,flags.visible[i-27].pose,0,x,y,unit,unit)
		elseif i==24 then
			local official<const> = game.referee
			local facing_octant<const> = (official.facing+16)>>5&7
			if official.appearance=='whistle' or official.appearance=='gesture' then
				local n<const> = official.appearance=='whistle' and facing_octant or (official.facing==192 and 3 or 0)
				emit(batch,(official.appearance=='whistle' and ref_kit.whistle_body or ref_kit.gesture_body)+n+lod,0,x,y,unit,unit)
				emit(batch,official.pose+n+lod,0,x,y,unit,unit)
			elseif official.appearance=='surprise' then
				if official.pose==0 then
					emit(batch,ref_kit.standing+facing_octant+lod,official.blush,x,y,unit,unit)
				else
					emit(batch,official.pose+lod,official.blush,x,y,unit,unit,official.facing==128)
				end
			elseif official.appearance=='spin' then
				local turn<const> = (official.spin_start+official.pose*official.spin_step+1)&7
				emit(batch,0x1280+turn+lod,0,x,y,unit,unit)
			elseif official.appearance=='fall' then
				emit(batch,official.pose+lod,0,x,y,unit,unit,official.facing==128)
				emit(batch,official.pose+15+lod,0,x,y,unit,unit)
			elseif official.appearance=='sidestep' then emit(batch,official.pose+lod,0,x,y,unit,unit,official.facing==128)
			elseif official.appearance=='card' or official.appearance=='protest' then
				local n<const> = official.facing==192 and 4 or 0
				local ink<const> = (game.set_piece.red and 0x165 or 0x164)-0x18
				emit(batch,official.pose+n+lod,ink,x,y,unit,unit)
			elseif official.appearance=='point' then
				local n<const> = official.facing==192 and 3 or 0
				emit(batch,ref_kit.pointing_body+n+lod,0,x,y,unit,unit,official.mirror)
				emit(batch,official.pose+n+lod,0,x,y,unit,unit)
			elseif official.appearance=='running' then emit(batch,ref_kit.run+((official.cycle>>2)<<3)+facing_octant+lod,0,x,y,unit,unit)
			else
				emit(batch,ref_kit.standing+facing_octant+lod,0,x,y,unit,unit)
			end
		elseif i<=22 and (impact==game.players[i] or torn_kit) then
			local a<const> = game.players[i]
			local kit<const> = 2*a.kit
			if a.squeeze then
				emit(batch,a.graphic,kit,x,y,unit,math.max(1,unit-a.squeeze))
				local u<const> = 256-math.min(255,((256-unit)*a.dust)>>8)
				emit(batch,a.layer2,0,x,y,u,u)
			elseif torn_kit then
				emit(batch,a.graphic,kit,x,y,unit,unit);emit(batch,a.layer2,0,x,y,unit,unit)
				if a.layer3~=0 then
					local u<const> = 256-math.min(255,((256-unit)*a.dust3)>>8)
					emit(batch,a.layer3,0,x,y,u,u)
				end
			else
				if a.layer3~=0 then emit(batch,a.layer3,kit,x,y,unit,unit) end
				emit(batch,a.graphic,kit,x,y,unit,unit)
				if a.layer2~=0 then emit(batch,a.layer2,0,x,y,unit,unit) end
			end
		elseif i==25 then emit(batch,holder.graphic,0,x,y,unit,unit)
		elseif i==23 then
			local frame<const> = ((b.heading>>3)&28)+((b.spin>>4)&3)
			local base<const> = 0x40+17*ball_lod
			if b.flags&ball_flags.powered~=0 then
				local turn<const> = ((b.heading+64)&128)~=0
				local spin<const> = b.spin>>4
				local hyper<const> = b.flags&ball_flags.hyper~=0
				if hyper then emit(batch,0x85+(ball_lod+1)*8+(spin&3)+(turn and 4 or 0),0,x,y,unit,unit) end
				emit(batch,0x73+(ball_lod+1)*6+((turn and -spin or spin)&65535)%6,hyper and 2 or 0,x,y,unit,unit)
			else emit(batch,base+ball_spin[frame],0,x,y,unit,unit) end
		else
			local a<const> = game.players[i]
			local plain<const> = a.plain
			if (not split or a~=holder) and a.graphic+lod<0x1721 then
				emit(batch,a.graphic+lod,plain&1==0 and (a.kit<<1) or 0,x,y,unit,unit)
			end
			if a.pair_graphic then emit(batch,a.pair_graphic+lod,a.pair_kit<<1,x,y,unit,unit) end
			if a.layer2~=0 then
				emit(batch,a.layer2+lod,plain&2==0 and (a.kit<<1) or 0,x,y,unit,unit)
			end
			if a.prop then emit(batch,a.prop,a.kit<<1,x,y,unit,unit,a.prop_mirror) end
			if a.layer3~=0 then emit(batch,a.layer3+lod,plain&4==0 and (a.kit<<1) or 0,x,y,unit,unit) end
			if (i==11 or i==22) and a.layer4~=0 then emit(batch,a.layer4,a.kit<<1,x,y,unit,unit) end
		end
		::next_draw::
	end
	-- da12 uses the pitch side, the permanent member bit and the
	-- physical port. A change of possession does not swap 1P and 2P.
	if not piet.player and not game:has_tag('await_kickoff') and (not g or g.hud) then
		for port=0,1 do
			local pad<const> = game.cup.pads[port]
			if pad.actor then
				if pad.marker_graphic then
					local size<const> = pad.marker_flying and 128 or 256
					emit(batch,pad.marker_graphic,0,
						160-(pad.marker_x >>> 16),240-(pad.marker_y >>> 16)-pad.marker_lift,size,size)
				end
				if pad.show_captain then emit(batch,0x11f5+port,0,160-pad.captain_x,240-pad.captain_y,256,256) end
			end
		end
	end
	return variant
end
return {compose=compose}
