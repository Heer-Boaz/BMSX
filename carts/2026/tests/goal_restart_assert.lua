require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local flank_keys<const> = require('tests/discipline_driver').flank_keys

-- World flank-shot: change only the last touch at 16E28 and, for the
-- two airborne cases, supply the remaining heights read by 17562.
local play<const> = function(last_touch,landing,spot,kickoff)
	local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
	match.rng=0x908e
	local keeper<const> = match.players[22]
	local ball<const>,score<const> = match.ball,match.score
	local scorer_x
	for tick=0x94e,0xe20 do match:advance(flank_keys(tick)) end
	if last_touch then match.owner=match.players[last_touch] end
	for tick=0xe21,kickoff do
		if landing and tick>=0xe3f and tick<=landing then keeper.z=landing-tick end
		match:advance(flank_keys(tick))
		if tick==0xe21 then assert(score.goals[0]==1 and score.goals[1]==0) end
		if last_touch==22 then
			if tick==landing then assert(match.tracking.lock~=keeper,'camera followed the keeper before landing') end
			if tick==landing+1 then assert(match.tracking.lock==keeper,'camera missed the own goal reaction') end
		elseif not last_touch then
			if tick==0xe40 then scorer_x=match.owner.x end
			if tick==landing then assert(match.owner.x>scorer_x,'scorer waited for the keeper') end
			if tick==0xeca then assert(not score.info.name,'early scorer card') end
			if tick==0xecb then assert(score.info.name,'missing scorer card') end
		end
		if tick==spot-1 then assert(ball.x >>> 16~=0 or ball.y >>> 16~=0xe80,'ball returned to centre early') end
		if tick==spot then assert(ball.x >>> 16==0 and ball.y >>> 16==0xe80,'ball not on the centre spot') end
		assert(match:has_tag('live_play')==(tick==kickoff),'kickoff at '..tick)
	end
	match.scene:dispose()
end

return {kind='unit',phase_cycles={field_own_goal=600000000,keeper_own_goal=600000000,diving_keeper=600000000},tests={
	field_own_goal=function() play(13,nil,0x1009,0x1121) end,
	keeper_own_goal=function() play(22,0xe47,0xfd4,0x110a) end,
	diving_keeper=function() play(nil,0xe47,0x1085,0x11e8) end,
}}
