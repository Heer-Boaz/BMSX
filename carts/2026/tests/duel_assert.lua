require('tests/football_world')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')

-- Original expectations: dev/tools/duel_digests.py. The optional
-- RAM word is test INPUT from before the actors start; nothing else is
-- restored. Production starts its own RNG at zero.
local compare<const> = function(measured)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	if measured then m.rng=0x908e end
	local play,actors,poses,teams,official=0x811c9dc5,0x811c9dc5,0x811c9dc5,0x811c9dc5,0x811c9dc5
	local until_tick<const> = measured and 0xabd or 0xa97
	for tick=0x94e,until_tick do
		match.advance(m,(tick>=0xa65 and tick<0xaa1) and 8 or 0)
		if tick>=0xa40 then
			local b<const>,owner<const> = m.ball,m.owner
			play=(play~b.flags)*16777619;play=(play~(b.x>>16))*16777619;play=(play~(b.y>>16))*16777619
			play=(play~(b.z>>16))*16777619;play=(play~b.speed)*16777619;play=(play~b.heading)*16777619
			play=(play~b.vz)*16777619;play=(play~(m.scroll_x&65535))*16777619;play=(play~(m.scroll_y&65535))*16777619
			play=(play~(owner.side*11+owner.slot))*16777619;play=(play~m.cup.pads[0].actor.slot)*16777619
			for i=1,12,11 do
				local a<const> = m.players[i]
				actors=(actors~(a.x&65535))*16777619;actors=(actors~(a.y&65535))*16777619;actors=(actors~a.z)*16777619
				actors=(actors~a.facing)*16777619;actors=(actors~a.target)*16777619
				actors=(actors~a.distance)*16777619;actors=(actors~a.bearing)*16777619
				if tick>=0xa65 and tick<=0xa97 then poses=(poses~a.graphic)*16777619 end
			end
			if measured then
				for i=1,22 do
					local a<const> = m.players[i]
					if a.slot~=10 then
						teams=(teams~(a.x&65535))*16777619;teams=(teams~(a.y&65535))*16777619
						teams=(teams~a.facing)*16777619;teams=(teams~a.target)*16777619
						teams=(teams~a.distance)*16777619;teams=(teams~a.bearing)*16777619
					end
				end
				local r<const> = m.referee
				official=(official~(r.x>>16))*16777619;official=(official~(r.y>>16))*16777619
				official=(official~r.facing)*16777619;official=(official~m.rng)*16777619
			end
			if tick==0xa6e then
				assert(m.owner==m.players[1] and m.players[12].z==1,'slide took possession before its first resume')
			elseif tick==0xa6f then
				assert(m.owner==m.players[12] and m.players[1].attacker==m.players[12] and b.x//65536== -305 and b.y//65536==3574,'tackle at wrong foot')
			elseif tick==0xa71 then assert(m.cup.pads[0].actor==m.players[2],'downed P1 not released')
			end
		end
	end
	assert(play==(measured and 0x06e55579 or 0x233fd10e),'ball/controller '..play)
	assert(actors==(measured and 0x67feb32c or 0x0e42b6cb),'duel actor '..actors)
	assert(poses==0x800534c9,'duel composites '..poses)
	if measured then
		assert(official==0xcc6813ff,'referee and random word '..official)
		assert(teams==0x63f68012,'outfields '..teams)
	end
end

return {kind='unit',tests={
	cold_straight_dribble=function() compare(false) end,
	original_opening_word=function() compare(true) end,
}}
