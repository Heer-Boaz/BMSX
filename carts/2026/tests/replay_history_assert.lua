require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local flank_keys<const> = require('tests/discipline_driver').flank_keys
local record<const> = require('video/replay_buffer').record
local weight<const> = require('rules/highlights')

-- World flank-shot: one extra woodwork marker at 31DE. An older post
-- must not qualify the goal, but its picture is still part of the film.
local flank<const> = function(post)
	local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
	match.rng=0x908e
	local duration=0
	for tick=0x94e,0x1500 do
		match:advance(flank_keys(tick))
		if tick==post then match.highlight=weight.woodwork end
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

return {kind='unit',phase_cycles={early_post=900000000,recent_post=900000000},tests={
	early_post=function() assert(flank(0xd10)==0,'old post triggered a replay') end,
	recent_post=function()
		local turns<const> = flank(0xe20)
		-- 1034C at F71 through 1043A at 1145, excluding the wipes.
		assert(turns==0x1145-0xf71,'replay duration: '..turns)
	end,
}}
