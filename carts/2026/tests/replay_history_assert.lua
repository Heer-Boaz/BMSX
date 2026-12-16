require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local flank_keys<const> = require('tests/discipline_driver').flank_keys
local record<const> = require('video/replay_buffer').record
local hit<const> = require('actors/footballer/hit_reactions').hit
local contact<const> = require('rules/contact')
local weight<const> = require('rules/highlights')

-- World flank-shot: one extra marker at 31DE. An older post
-- must not qualify the goal, but its picture is still part of the film.
local flank<const> = function(tick_mark,marker,effect)
	local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
	match.rng=0x908e
	local duration=0
	for tick=0x94e,0x1800 do
		-- World BF50: a fall beside the scorer is not necessarily a
		-- replay highlight. Let the defender take his own field turn.
		if tick==tick_mark and effect then hit(match.players[19],match.players[2],effect) end
		match:advance(flank_keys(tick))
		if tick==tick_mark and marker then match.highlight=marker end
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

return {kind='unit',phase_cycles={ordinary_fall=900000000,captain_sweep=900000000,early_post=900000000,recent_post=900000000,
	final_picture=900000000,after_recording=900000000,
	early_hit=1100000000,hit_before_shot=1100000000,hit_at_goal=1100000000},tests={
	ordinary_fall=function() assert(flank(0xe20,nil,contact.knockdown)==0,'ordinary fall triggered a replay') end,
	captain_sweep=function() assert(flank(0xe20,nil,contact.keep_facing|contact.captain_sweep)==0,'captain sweep triggered a replay') end,
	early_post=function() assert(flank(0xd10,weight.woodwork)==0,'old post triggered a replay') end,
	recent_post=function()
		local turns<const> = flank(0xe20,weight.woodwork)
		-- 1034C at F71 through 1043A at 1145, excluding the wipes.
		assert(turns==0x1145-0xf71,'replay duration: '..turns)
	end,
	-- Goal at E21. The tenth subsequent picture is still eligible.
	final_picture=function() assert(flank(0xe2b,weight.woodwork)==0x1145-0xf71) end,
	after_recording=function() assert(flank(0xe2c,weight.woodwork)==0) end,
	-- World 1034C to 1043A: the 95-turn return crosses the end of the
	-- recording only in the last case. All three include the slow pass.
	early_hit=function() assert(flank(0xd80,weight.impact)==0x149c-0xf71) end,
	hit_before_shot=function() assert(flank(0xdf0,weight.impact)==0x134c-0xf71) end,
	hit_at_goal=function() assert(flank(0xe20,nil,contact.knock_back)==0x131a-0xf71) end,
}}
