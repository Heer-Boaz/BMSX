require('tests/football_world')
local field<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local bench<const> = require('game/touchline')
local reactions<const> = require('content/coach_reactions')
local camera<const> = require('video/camera')

-- Compare the six visible poses and the shared field RNG with 2a7a7ae16.
-- Each pan hides one trio; the latest instruction must survive that gap.
local run<const> = function(react, expected)
	local match<const> = field(cup.new(0x13,0,0),6,1,3,0)
	match.rng, match.scroll_y = 0x87f1, 410
	local signature = 0
	for tick=1,3200 do
		match.scroll_x = (tick // 400) % 2 == 0 and -245 or 245
		if tick == 1600 then
			match.tracking.focal = 216
			camera.latch(match.tracking)
		end
		if react then
			local coach<const> = match.bench.coaches[0]
			local other<const> = match.bench.coaches[1]
			if tick == 10 then coach.reaction = reactions.goal
			elseif tick == 20 then coach.reaction = reactions.concede
			elseif tick == 121 then other.reaction = reactions.celebrate
			elseif tick == 260 then other.reaction = reactions.kickoff
			elseif tick == 555 then coach.reaction = reactions.disappointed
			elseif tick == 711 then coach.reaction = reactions.kickoff
			elseif tick == 900 then other.reaction = reactions.goal
			elseif tick == 1150 then other.reaction = reactions.two_down
			elseif tick == 1700 then other.reaction = reactions.kickoff end
		end
		bench.advance(match)
		for index=1,6 do
			local member<const> = match.bench[index]
			signature = signature * 31 + (member.visible and member.pose or 0)
		end
		signature = signature * 31 + match.rng
	end
	assert(signature == expected, 'bench '..signature)
end

return {kind='unit',phase_cycles={idle=180000000,reactions=180000000},tests={
	idle = function() run(false,-334454279) end,
	reactions = function() run(true,-215867980) end,
}}
