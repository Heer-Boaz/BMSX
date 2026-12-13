local apu<const> = require('cartlib/apu')
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local portrait<const> = require('game/score').portrait

-- 1fc3c tests the selected member, not the live field controller. A
-- knocked-out port still has its own SCORE / FOUL / TOTAL task here.
local begin<const> = function(f,match)
	f.player_x=0x1410000;f.player_speed=0x100000;f.panels={}
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.side>=0 then
			local row<const> = #f.panels
			local lost<const> = pad.side~=match.cup.side and match.score.goals[pad.side]<=match.score.goals[match.cup.side]
			f.panels[row+1]={pad=pad,expression=lost and 5 or 3,x=-64-(row<<10),speed=0x400,scroll=0,face_on=true}
		end
	end
end

local advance<const> = function(f)
	local age<const> = f.age
	if age==76 then -- 1f9c8: one start for both the card and the following scene
		sound.use_slots(music.round_clear.voices,15);music.band.start(music.round_clear,apu.sample_sequence())
	end
	if age>=84 and age<=114 then
		f.player_x=f.player_x-f.player_speed;f.player_speed=f.player_speed-0x6000
	end
	for i=1,#f.panels do
		local panel<const> = f.panels[i]
		local t<const> = age-10*(i-1) -- 1fc6c delays the next task launch by ten vblanks
		if t>=83 and t<=115 or t>=316 and t<=348 then
			-- 1fe9a: the PF reads two submissions back; the sprite
			-- list on the same scanout is itself one publication old.
			-- Relative to that visible sprite the PF lags by one.
			panel.scroll=panel.x
			if t<=113 or t>=316 and t<=346 then
				panel.x=panel.x+panel.speed;panel.speed=panel.speed+(t<=113 and -24 or 24)
			end
		end
		if t==82 then
			local p<const> = panel.pad
			p.face=panel.expression;p.face_step=0;p.face_wait=1
		end
		if t>=82 and panel.face_on then
			-- 1ff9e's PF face is published ahead of the visible sprite.
			-- 1fe58 clears it on the first exiting tile column. D6 is
			-- the scroll minus the 31 entry steps (31 * (1024 - 360)).
			if t>=315 and panel.x+panel.speed>=31*(1024-360)+0x1000 then panel.face_on=false
			else portrait(panel.pad,panel.expression) end
		end
	end
	return age==349+10*(#f.panels-1) -- 1fc92 waits for every panel to finish
end
return {begin=begin,advance=advance}
