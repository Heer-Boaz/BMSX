require('tests/football_world')
local challenge<const> = require('actors/footballer/challenges')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')

-- Controlled original runs, not two extra naturally occurring matches.
-- Same b352 entry as the physical duel. Change only the captain bit;
-- for the grounded c028 branch also set the pre-reaction orientation.
local compare<const> = function(ground)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	m.rng=0x908e
	local victim<const>,defender<const> = m.players[1],m.players[12]
	local h=0x811c9dc5
	for tick=0x94e,0xaaf do
		if tick==0xa6e then defender.captain=true end
		if ground and tick==0xa70 then victim.facing=defender.facing end
		match.advance(m,(tick>=0xa65 and tick<0xaa1) and 8 or 0)
		if tick>=0xa70 then
			h=(h~(victim.x&65535))*16777619;h=(h~(victim.y&65535))*16777619;h=(h~victim.z)*16777619
			h=(h~victim.facing)*16777619;h=(h~victim.target)*16777619
			h=(h~victim.draw_z)*16777619;h=(h~(victim.graphic+(victim.scale<0x20000 and 0x6e6 or 0)))*16777619
		end
	end
	assert(h==(ground and 0x8a61b847 or 0xc9d17daa),'captain reaction '..h)
end
return {kind='unit',tests={
	-- Counter-tackle from the paid fourth game: a sliding player takes the
	-- ball and is tackled before his own recovery list. No pose PC is seeded.
	counter_slide=function()
		local m<const> = field_entry(cup.new(0x13,0,0),33,4,3,0)
		local carrier<const>,victim<const>,tackler<const> = m.players[1],m.players[12],m.players[2]
		carrier.x,carrier.y=-32,0xe80;carrier.has_ball=true
		m.owner=carrier;m.ball.flags=0x8000
		victim.x,victim.y,victim.target=0,0xe80,128
		challenge.slide(victim);challenge.drift(victim);challenge.resume(m,victim)
		assert(m.owner==victim and victim.z==1,'first slide did not win the ball')
		tackler.x,tackler.y,tackler.target=-130,0xe80,0
		challenge.slide(tackler);challenge.drift(tackler);challenge.resume(m,tackler)
		assert(m.owner==tackler and victim.reaction,'no counter-tackle')
		-- C688/C690 DBRA words: 12 + 108 held ticks, then 9dce clears Z.
		for i=1,120 do assert(victim:resume_action(m) and victim.z==1,'knockdown duration') end
		assert(not victim:resume_action(m) and victim.z==0,'field re-entry')
		assert(not victim:resume_action(m),'abandoned slide ran after the knockdown')
	end,
	backwards_fall=function() compare(false) end,
	grounded_skid=function() compare(true) end,
}}
