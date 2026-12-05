local camera<const> = require('video/camera')
local rng<const> = require('game/random').advance
local s16<const> = require('game/words').signed16
local records<const>: *u16 = require('cartlib/rom_dir').resource('ic_touchline').addr+120
local animation<const> = require('game/sideline_animation')
local frames<const>: *u8 = animation.frames
local start<const>,playing<const> = animation.start,animation.playing

local new<const> = function()
	local bench<const> = {}
	for i=0,5 do
		local n<const> = 3*i
		local coach<const> = i==0 or i==3
		local x<const> = s16(records[n])
		bench[i+1]={x=x,y=records[n+1],kit=coach and (records[n+2]>>8)&1 or (x<0 and 1 or 0),
			coach=coach,visible=false,stage=0,timer=0,repeat_count=0,pc=0,delay=0,cell=0,pose=0}
	end
	return bench
end

local coach_pose<const> = function(m,a,far)
	-- 2223a/2228e: a bench command is consumed only when this coach
	-- is visible. The large screen portrait has a separate command.
	local command<const> = m.score.bench_command[a.kit]
	if command~=0 then
		m.score.bench_command[a.kit]=0
		if command==1 then a.stage=0
		else start(a,frames[48+command-2]);a.stage=4 end
	end
	repeat
		if a.stage==4 then playing(a);break end
		if a.stage==0 then a.timer=90+(rng(m)&255);a.cell=a.kit*28;a.stage=1 end
		if a.stage==1 then
			a.timer=a.timer-1
			if a.timer>=0 then break end
			a.repeat_count=3+(rng(m)&3);start(a,a.kit*11);a.stage=2
		end
		if a.stage==2 then
			if playing(a) then break end
			a.repeat_count=a.repeat_count-1
			if a.repeat_count>0 then start(a,a.pc-6)
			else start(a,a.pc);a.stage=3 end
		end
		if a.stage==3 then
			if playing(a) then break end
			a.stage=0
		end
	until false
	a.pose=0x13a3+a.cell+(far and (14+a.kit) or 0)
end

-- 23328..23380: one word seeds both repetitions and the rest between
-- programs. The second program begins at 23318, not on a new random choice.
local substitute_pose<const> = function(m,a,far)
	repeat
		if a.stage==0 then
			start(a,a.pc==32 and 32 or 22)
			local r<const> = (rng(m)&0x77f)+0x310
			a.repeat_count=r>>8;a.delay=r&255;a.stage=1
		end
		if a.stage==1 then
			if playing(a) then break end
			a.repeat_count=a.repeat_count-1
			if a.repeat_count>0 then start(a,a.pc-6);break end
			start(a,a.pc);a.stage=2
		end
		if a.stage==2 then
			if playing(a) then break end
			a.stage=3
		end
		a.delay=a.delay-1
		if a.delay~=0 then break end
		a.stage=0
	until false
	a.pose=0x140f+a.cell+(far and 6 or 0)
end

-- 2220c / 23292: only actors admitted by the original near/far projector
-- advance. They consume the same RNG as the field players, in scene order.
local advance<const> = function(m)
	for i=1,6 do
		local a<const> = m.bench[i]
		local sc<const>,sx<const>,sy<const> = camera.project(m,a.x,a.y,0)
		local far<const> = sc<=0x20000
		if a.coach then
			a.visible=far and ((sx+180)&65535)<368 and ((sy+48)&65535)<288 or
				not far and ((sx+200)&65535)<416 and ((sy+112)&65535)<352
		else
			a.visible=far and ((sx+176)&65535)<352 and ((sy+28)&65535)<272 or
				not far and ((sx+192)&65535)<384 and ((sy+72)&65535)<320
		end
		if a.visible then
			a.scale=far and sc*2 or sc;a.sx,a.sy=sx,sy
			if a.coach then coach_pose(m,a,far) else substitute_pose(m,a,far) end
		end
	end
end
return {new=new,advance=advance}
