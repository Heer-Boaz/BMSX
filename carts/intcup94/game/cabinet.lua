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
	local m<const> = {phase=credits==0 and title or start,tick=0,keys=keys,credits=credits,rng=rng,clock=clock}
	sound.use_slots(music.selection.voices,15)
	if credits==0 then cup.attract_draw(m) else music.band.start(music.selection,apu.sample_sequence()+credit_lead) end
	return m
end
local advance<const> = function(m,keys)
	if m.phase>=0 then
		local redraw<const>,next<const> = match.advance(m,keys)
		if m.result and m.result.scene==finish.attract then return true,enter(m.credits,m.keys,m.rng,(m.field_clock+m.tick)&65535) end
		return redraw,next
	end
	local edge<const> = switches.sample(m,keys)
	m.tick=m.tick+1;m.clock=(m.clock+1)&65535
	if m.phase==title then
		if m.credits~=0 then m.phase=start;m.tick=0;music.band.start(music.selection,apu.sample_sequence()+credit_lead)
		-- World 39e42 -> 3a124 -> 3a9d0. The title mark sounds
		-- once on the entrance, not as a looping selection tune.
		elseif m.tick==0xd3 then sound.play(0x34) end
	elseif m.phase==choose then
		if selection.advance(m,edge) then
			music.band.stop();sound.use_slots(0,11)
			local season<const>,away<const> = selection.draw_field(m)
			local next<const> = match.new(season,away,1,3,0,m.rng,(m.clock+69)&65535)
			next.keys=keys;next.credits=m.credits
			return true,next
		end
	elseif m.tick>=3 and edge&0x8080~=0 then
		m.phase=choose;selection.begin(m,edge)
	end
	return true
end
return {enter=enter,advance=advance,title=title,start=start,choose=choose}
