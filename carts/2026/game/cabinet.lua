local match_phase<const> = require('rules/match_phase')
local sound<const> = require('game/sound')
local music<const> = require('game/music')
local apu<const> = require('cartlib/apu')
local match<const> = require('game/match')
local cup<const> = require('game/cup')
local finish<const> = require('game/full_time')
local selection<const> = require('game/selection')
local switches<const> = require('game/credit')
-- Coin acceptance to 1b4aa spans eight cabinet intervals plus the next dispatch.
local credit_lead<const> = 9*28296*(apu.output_sample_rate_hz//25)//(1667875//25)
local title<const>,start<const>,choose<const> = -1,-2,-3

-- The attract title (39e42) and the credit screen (1b4a2) are different
-- controllers. Only 1d8ce may debit the first credit; a held Start is not
-- a second edge when the member/field controller takes over.
local enter<const> = function(credits,keys,rng,clock)
	local cabinet<const> = {phase=credits==0 and title or start,tick=0,keys=keys,credits=credits,rng=rng,clock=clock}
	sound.use_slots(music.selection.voices,15)
	if credits==0 then cup.attract_draw(cabinet) else music.band.start(music.selection,apu.sample_sequence()+credit_lead) end
	return cabinet
end
local advance<const> = function(cabinet,keys)
	if cabinet.phase>=match_phase.field_entry then
		local redraw<const>,next<const> = match.advance(cabinet,keys)
		if cabinet.result and cabinet.result.scene==finish.attract then return true,enter(cabinet.credits,cabinet.keys,cabinet.rng,(cabinet.field_clock+cabinet.tick)&65535) end
		return redraw,next
	end
	local edge<const> = switches.sample(cabinet,keys)
	cabinet.tick=cabinet.tick+1;cabinet.clock=(cabinet.clock+1)&65535
	if cabinet.phase==title then
		if cabinet.credits~=0 then cabinet.phase=start;cabinet.tick=0;music.band.start(music.selection,apu.sample_sequence()+credit_lead)
		-- World 39e42 -> 3a124 -> 3a9d0. The title mark sounds
		-- once on the entrance, not as a looping selection tune.
		elseif cabinet.tick==0xd3 then sound.play(0x34) end
	elseif cabinet.phase==choose then
		if selection.advance(cabinet,edge) then
			music.band.stop();sound.use_slots(0,11)
			local season<const>,away<const> = selection.draw_field(cabinet)
			local next<const> = match.new(season,away,1,3,0,cabinet.rng,(cabinet.clock+69)&65535)
			next.keys=keys;next.credits=cabinet.credits
			return true,next
		end
	elseif cabinet.tick>=3 and edge&0x8080~=0 then
		cabinet.phase=choose;selection.begin(cabinet,edge)
	end
	return true
end
return {enter=enter,advance=advance,title=title,start=start,choose=choose}
