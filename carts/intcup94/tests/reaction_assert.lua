local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')

-- Controlled original runs, not two extra naturally occurring matches.
-- Same b352 entry as the physical duel. Change only the captain bit;
-- for the grounded c028 branch also set the pre-reaction orientation.
local compare<const> = function(ground)
	local m<const> = field_entry(cup.new(0x13,0),6,1,3,0)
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
	backwards_fall=function() compare(false) end,
	grounded_skid=function() compare(true) end,
}}
