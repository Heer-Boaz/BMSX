require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local flank_keys<const> = require('tests/discipline_driver').flank_keys
local record<const> = require('video/replay_buffer').record
local hit<const> = require('actors/footballer/hit_reactions').hit
local contact<const> = require('rules/contact')
local weight<const> = require('rules/highlights')

-- World flank-shot with additional field actions or an injected marker. An older post
-- must not qualify the goal, but its picture is still part of the film.
local flank<const> = function(event)
	local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
	match.rng=0x908e
	local duration=0
	for tick=0x94e,0x1800 do
		-- World BF50: a fall beside the scorer is not necessarily a
		-- replay highlight. Let the defender take his own field turn.
		if tick==event.tick and event.effect then hit(match.players[19],match.players[2],event.effect) end
		match:advance(flank_keys(tick))
		if tick==event.tick and event.marker then match.highlight=event.marker end
		if event.jumps and (tick==0xd80 or tick==0xdf0) then
			match.players[10].state_machines:dispatch('contest_header')
		end
		record(match)
		if match:has_tag('replay_skippable') then duration=duration+1 end
		if tick>0xe21 and match:has_tag('live_play') then
			assert(match.score.goals[0]==1 and match.score.goals[1]==0)
			match.scene:dispose()
			return duration
		end
	end
	error('kickoff did not resume')
end

return {kind='unit',phase_cycles={contested_headers=1000000000,ordinary_fall=900000000,captain_sweep=900000000,early_post=900000000,recent_post=900000000,
	final_picture=900000000,after_recording=900000000,
	early_hit=1100000000,hit_before_shot=1100000000,hit_at_goal=1100000000},tests={
	-- B2A6 counts at takeoff even without a touch. Two jumps and
	-- the goal shot earn a replay slowed from the first jump.
	contested_headers=function()
		local turns<const> = flank({jumps=true})
		-- Actual jumps add shadow records, unlike injected markers.
		-- Slow motion must start earlier than on the last shot alone.
		assert(turns>0x1145-0xf71,'no early slow motion after the headers: '..turns)
	end,
	ordinary_fall=function() assert(flank({tick=0xe20,effect=contact.knockdown})==0,'ordinary fall triggered a replay') end,
	captain_sweep=function() assert(flank({tick=0xe20,effect=contact.keep_facing|contact.captain_sweep})==0,'captain sweep triggered a replay') end,
	early_post=function() assert(flank({tick=0xd10,marker=weight.woodwork})==0,'old post triggered a replay') end,
	recent_post=function()
		local turns<const> = flank({tick=0xe20,marker=weight.woodwork})
		-- 1034C at F71 through 1043A at 1145, excluding the wipes.
		assert(turns==0x1145-0xf71,'replay duration: '..turns)
	end,
	-- Goal at E21. The tenth subsequent picture is still eligible.
	final_picture=function() assert(flank({tick=0xe2b,marker=weight.woodwork})==0x1145-0xf71) end,
	after_recording=function() assert(flank({tick=0xe2c,marker=weight.woodwork})==0) end,
	-- World 1034C to 1043A: the 95-turn return crosses the end of the
	-- recording only in the last case. All three include the slow pass.
	early_hit=function() assert(flank({tick=0xd80,marker=weight.impact})==0x149c-0xf71) end,
	hit_before_shot=function() assert(flank({tick=0xdf0,marker=weight.impact})==0x134c-0xf71) end,
	hit_at_goal=function() assert(flank({tick=0xe20,effect=contact.knock_back})==0x131a-0xf71) end,
}}
