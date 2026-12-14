local library<const> = require('cartlib/fsm/library')
local progression<const> = require('cartlib/progression')
local match_phase<const> = require('rules/match_phase')
local sample_sequence<const>: *word = require('cartlib/apu').sample_sequence
local music<const> = require('game/music')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local flags<const> = require('game/score').flags
local shootout<const> = require('game/penalties')
local staff<const> = require('game/staff_roll')
local cup<const> = require('game/cup')
local card<const> = require('game/result_card')
local offer<const> = require('game/continue_offer')
local slide<const> = require('content/announcements').slide

-- 3c76: freeze the field, not the presentation or cabinet switches.
local begin<const> = function(match)
	match.result={
		director=match.state_machines:get_machine('full_time'),
		versus=match.teams[0].count>0 and match.teams[1].count>0,
		field_phase=match.phase,age=0,portrait=-1,redraw=true,
	}
	match.phase=match_phase.full_time
	match.state_machines:dispatch('time_expired')
end

local time_up<const> = function(match)
	local result<const>,score<const> = match.result,match.score
	local age<const> = result.age+1
	result.age=age
	flags(score)
	-- 3c98 drains the sound-stop list before 23b70 publishes the scroll.
	if age==4 then for seq=0x2c,0x2f do stands.stop(seq) end end
	if age==47 then sound.play(0x0d) end
	if age>=8 and age<129 then score.caption=6;score.slide=slide(age-8) end
	if age==131 then
		score.caption=0
		local side<const> = match.cup.side
		if not result.versus and score.goals[side]>score.goals[1-side] then return '/qualified' end
		return '/offer'
	end
end

local start_series<const> = function(match)
	local result<const> = match.result
	result.age,result.portrait,result.confirmed=0,-1,nil
	shootout.begin(match)
end

local penalties<const> = function(match)
	match.result.age=match.result.age+1
	flags(match.score)
	if not shootout.advance(match) then return end
	local side<const> = match.shootout.winning_side
	if not side or not match.teams[side].first then return '/offer' end
	cup.represent(match,side)
	return '/qualified'
end

local qualified<const> = function(match)
	local result<const> = match.result
	if card.advance(result,match.timelines) then
		match:emit('cup.qualified',match)
		if progression.get(match,'champion') then return '/champion' end
		return '/opponent_select'
	elseif result.reveal<224 then flags(match.score) end
end

-- The roulette accepts any participating seat. Film skips require a
-- player still on the field. Neither screen accepts continue payments.
local actions<const> = function(match,active_only)
	local keys=0
	for port=0,1 do
		local pad<const> = match.cup.pads[port]
		if pad.side>=0 and (not active_only or pad.actor) then
			keys=keys|((match.result.pressed>>pad.shift)&255)
		end
	end
	return keys
end

local select_opponent<const> = function(match)
	local result<const> = match.result
	result.age=result.age+1
	if cup.advance(match,result,actions(match,false)) then return '/next_game' end
end

local champion<const> = function(match)
	if match.timelines:advance('champion').ended then
		music.band.stop()
		return '/credits_roll'
	end
end

local credits<const> = function(match)
	local result<const> = match.result
	result.age=result.age+1
	if staff.advance(match,result,actions(match,true)) then
		match.score.caption=0
		return '/game_over'
	end
end

local game_over<const> = function(match)
	local result<const>,score<const> = match.result,match.score
	result.age=result.age+1
	-- 281c8 to 3eac: 18 ticks on the field, 26 after the ending.
	local tick<const> = result.age-(result.ending and 26 or 18)
	if tick==0 then music.band.start(music.game_over,*sample_sequence) end
	result.redraw=tick>=2 and tick<=42
	if result.redraw then score.caption=7;score.slide=320-8*(tick-2) end
	if tick==42 then sound.play(0x88) end
	if tick==343 then return '/attract' end
end

local register<const> = function()
	library.register('full_time',{
		initial='idle',
		states={
			idle={on={time_expired='/time_up'}},
			time_up={update=time_up},
			offer=offer.offer,choice=offer.choice,accepted=offer.accepted,refused=offer.refused,
			penalties={entering_state=start_series,update=penalties},
			qualified={entering_state=card.begin,update=qualified},
			opponent_select={entering_state=cup.enter,update=select_opponent},
			champion={entering_state=card.champion,update=champion},
			credits_roll={entering_state=function(match)
				match.result.age=0
				staff.begin(match,match.result)
			end,update=credits},
			game_over={entering_state=function(match) match.result.age=0 end,update=game_over},
			attract={},retry={},next_game={},
		},
	})
end

-- The director owns this turn. During PK it advances the penalty machine
-- before inspecting its verdict; the frozen pitch does not get a turn.
local advance<const> = function(match,pressed)
	local result<const> = match.result
	local director<const> = result.director
	if director.active_frame_work then
		result.pressed=pressed
		director:update()
	end
	return result.redraw
end
return {register=register,begin=begin,advance=advance}
