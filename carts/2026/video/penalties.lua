local images<const> = require('video/illustrations')
local camera<const> = require('video/camera')
local art<const> = require('video/indexed')
local slide<const> = require('game/score').slide

local seats<const> = {[0]='pk_first','pk_second'}
local markers<const> = {[0]='pk_player_1','pk_player_2'}
local kick<const> = {[0]='pk_kick_1','pk_kick_2'}
local save<const> = {[0]='pk_save_1','pk_save_2'}
local attempts<const> = {[0]='pk_scored','pk_missed','pk_unused'}

local marker<const> = function(batch,pad,sx,sy,scale,tint)
	local lift<const> = scale*192//524288
	images.panel(batch,pad and markers[pad.port] or 'pk_cpu',136-sx+lift,240-sy-lift,64,16,0,tint)
end

local draw<const> = function(batch,match,tint)
	local shootout<const>,ball<const> = match.shootout,match.ball
	local stance<const> = shootout.goalkeeper.penalty
	local shooting_side<const> = shootout.side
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
	local unit=math.min(256,sc//1024)
	art.draw(batch,shootout.shooter_pose,2*shootout.shooter_kit,160-sx,240-sy,unit,unit)
	if shootout.target<0 and shootout.wind<0 then marker(batch,shootout.taker,sx,sy,sc,tint) end
	sc,sx,sy=camera.project(match,stance.x//65536,0x480,stance.z//65536)
	unit=math.min(256,sc//1024)
	art.draw(batch,stance.sprite,2*shootout.goalkeeper.side,160-sx,240-sy,unit,unit)
	if shootout.target<0 and shootout.wind<0 then marker(batch,stance.controller,sx,sy,sc,tint) end
	if not stance.saved then
		sc,sx,sy=camera.project(match,ball.x//65536,ball.y//65536,ball.z//65536)
		sc=sc*2//3
		local base=0x51
		if sc>=0x20000 then sc=sc>>1;base=0x62 end
		unit=math.min(256,sc//1024)
		local spin<const> = (ball.spin>>4)&3
		art.draw(batch,base+(spin==0 and 1 or (spin==1 and 3 or (spin==2 and 11 or 10))),0,160-sx,240-sy,unit,unit)
	end
	-- 2d104: the pair of PF rectangles follows the goal, not the HUD.
	if match.scroll_y<48 then
		sc,sx,sy=camera.project(match,0x200,0x400,0)
		unit=math.max(256,(sc<<8)//0x2594d)
		art.draw(batch,0x1a30+2*shootout.net+1,0,160-sx,240-sy-168*unit//256,unit,unit,true)
		art.draw(batch,0x1a30+2*shootout.net,0,160-sx,240-sy-168*unit//256,unit,unit)
	end
	local a<const> = shootout.age
	if shootout.kicks==0 and a>=31 and a<152 then images.panel(batch,'announce_pk',112+(shootout.single_side==0 and 1 or -1)*slide(a-31),96,96,48,0) end
	if shootout.resolved==3 and shootout.after>=1 and shootout.after<=121 then images.panel(batch,'announce_goal',96+(shooting_side==0 and 1 or -1)*slide(shootout.after-1),96,128,48,0) end
	images.panel(batch,'pk_meter',272,80,32,144,0,tint)
	local power<const> = shootout.power
	if power>0 then
		images.panel(batch,'pk_power',288,208-power,16,112,0,tint,nil,208)
		if power%16==1 then images.panel(batch,'pk_tip',288,208-power,16,1,0,tint) end
	end
	local age<const> = a-(shootout.kicks==0 and 173 or 49)
	if shootout.wind<0 and age>=15 and age%60>=15 then
		if shootout.taker then images.panel(batch,kick[shootout.taker.port],128,32,64,48,0,tint) end
		if stance.controller then images.panel(batch,save[stance.controller.port],80,176,160,32,0,tint) end
	end
	if not shootout.single_side and (shootout.kicks>0 or a>=77) then
		images.panel(batch,'pk_board',0,176,112,48,0,tint)
		images.panel(batch,shootout.paired and 'pk_pair' or seats[shootout.first_port],5,188,32,16,0,tint)
		images.panel(batch,shootout.versus and 'pk_opponent' or 'pk_computer',5,201,32,16,0,tint)
		for i=0,9 do
			local mark<const> = shootout.marks[i]
			if mark then images.panel(batch,attempts[mark],33+(i>>1)*14,188+(i&1)*13,16,16,0,tint) end
		end
	end
end

return {draw=draw}
