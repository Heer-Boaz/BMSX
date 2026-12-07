local camera<const> = require('video/camera')
local art<const> = require('video/indexed')
local slide<const> = require('game/score').slide

local draw<const> = function(batch,match)
	local p<const>,b<const> = match.shootout,match.ball
	local odd<const> = p.side
	-- 18f52/30f0: in the shootout only an airborne ball publishes a
	-- shadow. Its two-thirds zoom is projected at Z=0, before the actors.
	if not p.saved and b.z//65536~=0 then
		local floor_sc,sx<const>,sy<const> = camera.project(match,b.x//65536,b.y//65536,0)
		floor_sc=floor_sc*2//3
		local id=0x9f
		if floor_sc>=0x20000 then floor_sc=floor_sc>>1;id=0xa0 end
		local u<const> = math.min(256,(floor_sc+1023)//1024)
		art.draw(batch,id,0,160-sx,240-sy,u,u)
	end
	local sc,sx,sy=camera.project(match,0x180,0x1080,0)
	local unit=math.min(256,sc//1024)
	art.draw(batch,p.shooter_pose,2*p.shooter_kit,160-sx,240-sy,unit,unit)
	if p.target<0 and p.wind<0 then art.draw(batch,p.taker and 0x15f2+p.taker.port or 0x15f1,0,200-sx+sc*192//524288,256-sy-sc*192//524288,256,256) end
	sc,sx,sy=camera.project(match,p.keeper_x//65536,0x480,p.keeper_z//65536)
	unit=math.min(256,sc//1024)
	art.draw(batch,p.keeper_pose,2*(1-odd),160-sx,240-sy,unit,unit)
	if p.target<0 and p.wind<0 then art.draw(batch,p.goalie and 0x15f2+p.goalie.port or 0x15f1,0,200-sx+sc*192//524288,256-sy-sc*192//524288,256,256) end
	if not p.saved then
		sc,sx,sy=camera.project(match,b.x//65536,b.y//65536,b.z//65536)
		sc=sc*2//3
		local base=0x51
		if sc>=0x20000 then sc=sc>>1;base=0x62 end
		unit=math.min(256,sc//1024)
		local spin<const> = (b.spin>>4)&3
		art.draw(batch,base+(spin==0 and 1 or (spin==1 and 3 or (spin==2 and 11 or 10))),0,160-sx,240-sy,unit,unit)
	end
	-- 2d104: the pair of PF rectangles follows the goal, not the HUD.
	if match.scroll_y<48 then
		sc,sx,sy=camera.project(match,0x200,0x400,0)
		unit=math.max(256,(sc<<8)//0x2594d)
		art.draw(batch,0x1a30+2*p.net+1,0,160-sx,240-sy-168*unit//256,unit,unit,true)
		art.draw(batch,0x1a30+2*p.net,0,160-sx,240-sy-168*unit//256,unit,unit)
	end
	local a<const> = p.age
	if p.kicks==0 and a>=31 and a<152 then art.draw(batch,0x18a7,0,112+(p.single_side==0 and 1 or -1)*slide(a-31),96,256,256) end
	if p.resolved==3 and p.after>=1 and p.after<=121 then art.draw(batch,0x18a8,0,96+(odd==0 and 1 or -1)*slide(p.after-1),96,256,256) end
	-- 2d1d6: fill the column in sixteenths over its fixed printed scale.
	art.draw(batch,0x15cc,0,304,208,256,256)
	for i=0,(p.power>>4)-1 do art.draw(batch,0x15dc,0,304,208-16*i,256,256) end
	if p.power&15~=0 then art.draw(batch,0x15cc+(p.power&15),0,304,208-(p.power&~15),256,256) end
	local age<const> = a-(p.kicks==0 and 173 or 49)
	if p.wind<0 and age>=15 and age%60>=15 then
		if p.taker then art.draw(batch,0x1618+p.taker.port,0,160,64,256,256) end
		if p.goalie then art.draw(batch,0x161c+p.goalie.port,0,160,192,256,256) end
	end
	if not p.single_side and (p.kicks>0 or a>=77) then
		art.draw(batch,0x15dd,0,56,200,256,256)
		art.draw(batch,0x15de+p.top_name,0,56,200,256,256)
		art.draw(batch,0x15de+p.bottom_name,0,56,200,256,256)
		for i=0,9 do
			local mark<const> = p.marks[i]
			if mark then art.draw(batch,0x15e9+mark,0,49+(i>>1)*14,204+(i&1)*13,256,256) end
		end
	end
end

return {draw=draw}
