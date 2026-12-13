local referee<const> = require('content/continue_referee')
local match_phase<const> = require('rules/match_phase')
local apu<const> = require('cartlib/apu')
local music<const> = require('game/music')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local flags<const> = require('game/score').flags
local shootout<const> = require('game/penalties')
local staff<const> = require('game/staff_roll')
local cup<const> = require('game/cup')
local controls<const> = require('game/controls')
local card<const> = require('game/result_card')
local slide<const> = require('game/score').slide

-- The main match controller, not the HUD clock, observes 00:00 at 3c76.
-- 972 stops the pitch tasks. Task 31 and the continue controller have
-- their own clocks; no more player contacts, camera pans or match seconds.
local time_up<const>,offer<const>,refused<const>,accepted<const> = 1,2,3,4
local over<const>,retry<const>,qualified<const>,choice<const>,penalties<const> = 5,6,7,8,9

local opponent_select<const>,attract<const>,next_game<const>,champion<const>,credits_roll<const> = 10,11,12,13,14

local begin<const> = function(match)
	local field_phase<const> = match.phase
	match.phase=match_phase.full_time
	local versus<const> = match.teams[0].count>0 and match.teams[1].count>0
	match.result={scene=time_up,versus=versus,field_phase=field_phase,age=0,portrait=-1,watch=200066,watch_on=false,sign=false,choice=0,paid=0}
end

local accept<const> = function(match)
	local f<const> = match.result
	f.scene=accepted;f.age=0
	match.timelines:register('continue_referee',referee.accepted)
	match.timelines:play('continue_referee')
	sound.play(0x08)
end

local advance<const> = function(match,pressed)
	local f<const>,s<const> = match.result,match.score
	if f.scene==attract then return false end
	f.age=f.age+1
	local age<const> = f.age
	local was_paid<const> = f.paid
	local can_pay<const> = f.scene==offer and age>34 or f.scene==accepted or f.scene==choice
	local keys=0
	for port=0,1 do
		local p<const> = match.cup.pads[port]
		if p.side>=0 then
			local edge<const> = (pressed>>p.shift)&255
			if can_pay and edge&128~=0 and f.paid&(1<<port)==0 and match.credits~=0 then
				match.credits=match.credits-1;f.paid=f.paid|(1<<port);s.fraction=255
			end
			if (f.scene~=choice or f.paid&(1<<port)~=0) and (f.scene~=credits_roll or p.actor) then keys=keys|edge end
		end
	end
	if f.scene<=accepted or f.scene==qualified and age<65 or f.scene==penalties or f.scene==choice then flags(s) end
	if f.scene==penalties then
		local decision<const> = shootout.advance(match,match.keys,(match.field_clock+match.tick)&65535)
		if decision==shootout.both_out or decision~=0 and not match.teams[2-decision].first then -- 3f24: carry set, another continue on the shootout field
			match.result={scene=offer,age=0,portrait=-1,watch=200066,watch_on=false,sign=false,choice=0,paid=0}
		elseif decision~=0 then
			local side<const> = 2-decision
			match.cup.side=side;match.cup.country=match.teams[side].id;match.cup.excluded[match.cup.country]=true
			f.scene=qualified;f.age=0;card.begin(f,match)
		end
	elseif f.scene==time_up then
		-- 3c98: three vblanks; 3f9e drains the sound-stop list; 3cb0
		-- issues banner 0e. 23b70 publishes the scroll one tick later.
		if age==4 then for seq=0x2c,0x2f do stands.stop(seq) end end -- 3cac -> 3ffe
		if age==47 then sound.play(0x0d) end -- 237fa[0e], 23cce: TIME UP
		if age>=8 and age<129 then s.caption=6;s.slide=slide(age-8) end
		if age==131 then
			s.caption=0;f.age=0
			if not f.versus and s.goals[match.cup.side]>s.goals[1-match.cup.side] then f.scene=qualified;card.begin(f,match)
			else f.scene=offer end
		end
	elseif f.scene==offer then
		if age==32 then
			match.timelines:register('continue_referee',referee.wait)
			match.timelines:play('continue_referee')
			f.watch_on=true;f.sign=match.credits==0
		elseif age>32 then match.timelines:advance('continue_referee') end
		if age>=34 then
			if match.credits~=0 then f.sign=false end
			if was_paid==0 then
				if age==34 then return true end
				-- e716: D7:D6:D5 are packed decimal 20:00:66.
				-- SBCD #67, #01, #00 subtracts 167 ten-thousandths.
				-- An action edge instead subtracts exactly one second.
				f.watch=f.watch-(keys&0xb0~=0 and 10000 or 167)
				if f.watch>=0 then return true end
				f.watch=0
				if f.paid==0 then
					f.age=0;f.scene=refused
					match.timelines:register('continue_referee',referee.refused)
					match.timelines:play('continue_referee')
					return true
				end
			end
			f.sign=false
			f.watch_on=s.goals[0]~=s.goals[1] or match.shootout~=nil or match.round==7 -- e77e..e78c
			if f.watch_on then accept(match) else f.scene=choice;f.age=0 end
		end
	elseif f.scene==refused then
		-- The referee and stopped watch remain on the field during the fade.
		if match.timelines:advance('continue_referee').ended then f.scene=over;f.age=0 end
	elseif f.scene==over then
		-- 281c8 to 3eac: 18 ticks on the existing match field, 26
		-- after 25c90 returns. The banner owns its clock from cue 56.
		local t<const> = age-(f.ending and 26 or 18)
		if t==0 then
			sound.use_slots(music.game_over.voices,15);music.band.start(music.game_over,apu.sample_sequence())
		end
		if t>=2 and t<=42 then s.caption=7;s.slide=320-8*(t-2) end
		if t==42 then sound.play(0x88) end -- 23cce: speech over the score
		-- 23e80 holds 300 ticks; 3ebc returns on the next tick.
		-- There is no STOP 56: its last keys release on the EN board.
		if t==343 then f.scene=attract end
		return t>=2 and t<=42
	elseif f.scene==accepted then
		if match.timelines:advance('continue_referee').ended then
			for port=0,1 do
				local pad<const> = match.cup.pads[port]
				if pad.side>=0 and f.paid&(1<<port)==0 then controls.leave(match,pad) end
			end
			local first<const> = f.paid&1~=0 and match.cup.pads[0] or match.cup.pads[1]
			match.cup.side=first.side;match.cup.country=match.teams[first.side].id;match.cup.excluded[match.cup.country]=true
			if f.confirmed and f.choice==0 then
				f.scene=penalties;f.age=0;f.portrait=-1;f.confirmed=nil;shootout.begin(match)
			elseif f.versus then
				-- 3d18..3d78: extend this field with its score and ball,
				-- not a fresh 0-0 round. Only the paying ports return.
				s.minutes=match.cup.pads[0].actor and match.cup.pads[1].actor and 3 or 1
				s.seconds=s.minutes==3 and 0 or 30;s.fraction=54
				match.phase=f.field_phase;match.result=nil;stands.start(0x3c);stands.start(0x6b)
			else f.scene=retry end
		end
	elseif f.scene==choice then
		-- e860: appeared only after a paid drawn match, not a free
		-- penalty shootout at every drawn full-time whistle.
		match.timelines:advance('continue_referee')
		if age>16 and not f.confirmed then
			if age<616 and keys&0xb0==0 then
				if keys&3~=0 then f.choice=1-f.choice end
			else f.confirmed=age end
		elseif f.confirmed and age==f.confirmed+16 then
			accept(match)
		end
	elseif f.scene==qualified then
		-- 1f932 transfers a win to the score/opponent-selection task.
		-- Its following opponent is not the first-round French team.
		if card.advance(f,match.timelines) then
			if match.round==7 then f.scene=champion;f.age=0
			else f.scene=opponent_select;cup.enter(match,f) end
		end
	elseif f.scene==opponent_select then
		if cup.advance(match,f,keys) then f.scene=next_game end
	elseif f.scene==champion then
		-- 20092: no eighth opponent. 128 ticks to command 0f, 120
		-- before the fade and a final 90 before the staff-roll controller.
		if age==128 then sound.play(0x49) end -- 200b8
		if age==248 then music.band.fade(apu.sample_sequence()) end -- 200de, after the voice
		if age==338 then
			music.band.stop();sound.use_slots(0,11) -- 200f6, before control passes to 25c90
			f.scene=credits_roll;f.age=0
			staff.begin(match,f)
		end
	elseif f.scene==credits_roll then
		if staff.advance(match,f,keys) then f.scene=over;f.age=0;s.caption=0 end
	end
	return true
end
return {begin=begin,advance=advance,time_up=time_up,offer=offer,refused=refused,accepted=accepted,
	game_over=over,retry=retry,qualified=qualified,choice=choice,penalties=penalties,opponent_select=opponent_select,attract=attract,next_game=next_game,champion=champion,credits_roll=credits_roll}
