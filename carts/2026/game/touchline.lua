local camera<const> = require('video/camera')
local rng<const> = require('game/random').advance
local s16<const> = require('game/words').signed16
local records<const>: *u16 = require('bmsx/assets').bin_ic_touchline_addr+120
local animation<const> = require('game/sideline_animation')
local frames<const>: *u8 = animation.frames
local start<const>,playing<const> = animation.start,animation.playing

local reactions<const> = require('content/coach_reactions')

-- The two disappointed close-ups share a single touchline animation.
local coach_program<const> = {
	[reactions.concede] = frames[48],
	[reactions.two_down] = frames[49],
	[reactions.disappointed] = frames[49],
	[reactions.goal] = frames[50],
	[reactions.celebrate] = frames[51],
}

local new<const> = function()
	local bench<const> = { coaches = {} }
	for i=0,5 do
		local n<const> = 3*i
		local coach<const> = i==0 or i==3
		local x<const> = s16(records[n])
		bench[i+1]={x=x,y=records[n+1],kit=coach and (records[n+2]>>8)&1 or (x<0 and 1 or 0),
			coach=coach,visible=false,stage=0,timer=0,repeat_count=0,pc=0,delay=0,cell=0,pose=0}
		if coach then bench.coaches[bench[i+1].kit] = bench[i+1] end
	end
	return bench
end

local coach_pose<const> = function(match,attendant,far)
	-- 2223a/2228e: a hidden coach keeps the latest reaction until visible.
	local reaction<const> = attendant.reaction
	if reaction then
		attendant.reaction = nil
		if reaction == reactions.kickoff then
			attendant.stage = 0
		else
			start(attendant, coach_program[reaction])
			attendant.stage = 4
		end
	end
	repeat
		if attendant.stage==4 then playing(attendant);break end
		if attendant.stage==0 then attendant.timer=90+(rng(match)&255);attendant.cell=attendant.kit*28;attendant.stage=1 end
		if attendant.stage==1 then
			attendant.timer=attendant.timer-1
			if attendant.timer>=0 then break end
			attendant.repeat_count=3+(rng(match)&3);start(attendant,attendant.kit*11);attendant.stage=2
		end
		if attendant.stage==2 then
			if playing(attendant) then break end
			attendant.repeat_count=attendant.repeat_count-1
			if attendant.repeat_count>0 then start(attendant,attendant.pc-6)
			else start(attendant,attendant.pc);attendant.stage=3 end
		end
		if attendant.stage==3 then
			if playing(attendant) then break end
			attendant.stage=0
		end
	until false
	attendant.pose=0x13a3+attendant.cell+(far and (14+attendant.kit) or 0)
end

-- 23328..23380: one word seeds both repetitions and the rest between
-- programs. The second program begins at 23318, not on a new random choice.
local substitute_pose<const> = function(match,attendant,far)
	repeat
		if attendant.stage==0 then
			start(attendant,attendant.pc==32 and 32 or 22)
			local r<const> = (rng(match)&0x77f)+0x310
			attendant.repeat_count=r>>8;attendant.delay=r&255;attendant.stage=1
		end
		if attendant.stage==1 then
			if playing(attendant) then break end
			attendant.repeat_count=attendant.repeat_count-1
			if attendant.repeat_count>0 then start(attendant,attendant.pc-6);break end
			start(attendant,attendant.pc);attendant.stage=2
		end
		if attendant.stage==2 then
			if playing(attendant) then break end
			attendant.stage=3
		end
		attendant.delay=attendant.delay-1
		if attendant.delay~=0 then break end
		attendant.stage=0
	until false
	attendant.pose=0x140f+attendant.cell+(far and 6 or 0)
end

-- 2220c / 23292: only actors admitted by the original near/far projector
-- advance. They consume the same RNG as the field players, in scene order.
local advance<const> = function(match)
	for i=1,6 do
		local attendant<const> = match.bench[i]
		local sc<const>,sx<const>,sy<const> = camera.project(match,attendant.x,attendant.y,0)
		local far<const> = sc<=0x20000
		if attendant.coach then
			attendant.visible=far and ((sx+180)&65535)<368 and ((sy+48)&65535)<288 or
				not far and ((sx+200)&65535)<416 and ((sy+112)&65535)<352
		else
			attendant.visible=far and ((sx+176)&65535)<352 and ((sy+28)&65535)<272 or
				not far and ((sx+192)&65535)<384 and ((sy+72)&65535)<320
		end
		if attendant.visible then
			attendant.scale=far and sc*2 or sc;attendant.sx,attendant.sy=sx,sy
			if attendant.coach then coach_pose(match,attendant,far) else substitute_pose(match,attendant,far) end
		end
	end
end
return {new=new,advance=advance}
