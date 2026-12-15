local rom<const> = require('bmsx/assets')
local image<const> = require('cartlib/gx/image')
local list<const> = require('cartlib/gx/command_list')
local images<const> = require('video/illustrations')
local camera<const> = require('video/camera')
local art<const> = require('video/indexed')

local seats<const> = {[0]=rom.image_pk_first_addr,rom.image_pk_second_addr}
local markers<const> = {[0]=rom.image_pk_player_1_addr,rom.image_pk_player_2_addr}
local kick<const> = {[0]=rom.image_pk_kick_1_addr,rom.image_pk_kick_2_addr}
local save<const> = {[0]=rom.image_pk_save_1_addr,rom.image_pk_save_2_addr}
local attempts<const> = {[0]=rom.image_pk_scored_addr,rom.image_pk_missed_addr,rom.image_pk_unused_addr}

local marker<const> = function(batch,pad,sx,sy,scale,tint)
	local lift<const> = scale*192//524288
	images.panel(batch,pad and markers[pad.port] or rom.image_pk_cpu_addr,136-sx+lift,240-sy-lift,64,16,0,tint)
end

local draw<const> = function(batch,match,tint)
	local shootout<const>,ball<const> = match.shootout,match.ball
	local stance<const> = shootout.goalkeeper.penalty
	-- 18f52/30f0: in the shootout only an airborne ball publishes a
	-- shadow. Its two-thirds zoom is projected at Z=0, before the actors.
	if not stance.saved and ball.z//65536~=0 then
		local floor_sc,sx<const>,sy<const> = camera.project(match,ball.x//65536,ball.y//65536,0)
		floor_sc=floor_sc*2//3
		local id=0x9f
		if floor_sc>=0x20000 then floor_sc=floor_sc>>1;id=0xa0 end
		local u<const> = math.min(256,(floor_sc+1023)//1024)
		art.draw(batch,id,0,160-sx,240-sy,u,u)
	end
	local sc,sx,sy=camera.project(match,0x180,0x1080,0)
	local unit=math.min(256,(sc+1023)//1024)
	art.draw(batch,shootout.shooter_pose,2*shootout.shooter_kit,160-sx,240-sy,unit,unit)
	if not shootout.locked then marker(batch,shootout.taker,sx,sy,sc,tint) end
	sc,sx,sy=camera.project(match,stance.x//65536,0x480,stance.z//65536)
	unit=math.min(256,(sc+1023)//1024)
	art.draw(batch,stance.sprite,2*shootout.goalkeeper.side,160-sx,240-sy,unit,unit)
	if not shootout.locked then marker(batch,stance.controller,sx,sy,sc,tint) end
	if not stance.saved then
		sc,sx,sy=camera.project(match,ball.x//65536,ball.y//65536,ball.z//65536)
		sc=sc*2//3
		local base=0x51
		if sc>=0x20000 then sc=sc>>1;base=0x62 end
		unit=math.min(256,(sc+1023)//1024)
		local spin<const> = (ball.spin>>4)&3
		art.draw(batch,base+(spin==0 and 1 or (spin==1 and 3 or (spin==2 and 11 or 10))),0,160-sx,240-sy,unit,unit)
	end
	local dx<const> = shootout.net_step
	if dx then
		local dy<const> = (dx&~1)-2
		local net<const> = 0x1a30+2*shootout.net
		art.draw_plane(batch,net,shootout.net_u,shootout.net_v,dx,dy)
		art.draw_plane(batch,net+1,shootout.net_u,shootout.net_v,dx,dy)
	end
	if shootout.penalty_slide then images.panel(batch,rom.image_announce_pk_addr,128+shootout.penalty_slide,96,80,48,0) end
	if shootout.goal_slide then images.panel(batch,rom.image_announce_goal_addr,96+shootout.goal_slide,96,128,48,0) end
	images.panel(batch,rom.image_pk_meter_addr,272,80,32,144,0,tint)
	local power<const> = shootout.fill
	if power>0 then
		images.panel(batch,rom.image_pk_power_addr,288,208-power,16,112,0,tint,nil,208)
		if power%16==1 then images.panel(batch,rom.image_pk_tip_addr,288,208-power,16,1,0,tint) end
	end
	if shootout.show_prompts then
		if shootout.taker then images.panel(batch,kick[shootout.taker.port],128,32,64,48,0,tint) end
		if stance.controller then images.panel(batch,save[stance.controller.port],80,176,160,32,0,tint) end
	end
	local h<const> = shootout.board_scale_y
	if not h then return end
	local first<const> = shootout.paired and rom.image_pk_pair_addr or seats[shootout.first_port]
	local second<const> = shootout.versus and rom.image_pk_opponent_addr or rom.image_pk_computer_addr
	-- 2ce24: the plate and both labels unfold around (56,200).
	if h==1 then
		-- At minimum height the flipped sprite chain samples only the
		-- last row of each label. The plate's last row is transparent.
		local w<const> = shootout.board_scale_x
		local left<const>,right<const> = 56-(51*w)//256,56-(19*w)//256
		for i=1,2 do
			local src<const> = image.acquire(batch,i==1 and second or first)
			if batch.word_count+10>batch.word_capacity then list.submit(batch) end
			image.draw_quad(src,batch,0,15,31,15,0,15,31,15,left,199,right,199,left,200,right,200,tint,0)
		end
		return
	end
	-- All three sprite strips share one cell height.
	local rows<const> = h>>4
	images.panel(batch,rom.image_pk_board_addr,0,200+(-24*h)//256,112,3*rows,0,tint)
	images.panel(batch,first,5,200+(-12*h)//256,32,rows,0,tint)
	images.panel(batch,second,5,200+h//256,32,rows,0,tint)
	if h<256 then return end
	for i=0,9 do
		local mark<const> = shootout.marks[i]
		if mark then images.panel(batch,attempts[mark],33+(i>>1)*14,188+(i&1)*13,16,16,0,tint) end
	end
end

return {draw=draw}
