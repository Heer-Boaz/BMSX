local random<const> = require('game/random').advance
local progression<const> = require('cartlib/progression')

local base_level<const> = require('rules/cabinet').difficulty*3

-- 3B2C runs before either team has been admitted. Only a late
-- opponent (D922) or two opposing renewals (3D2E) select level 8.
local field_level<const> = function(round,opposed)
	return opposed and 8 or base_level+3*(round-1)
end

-- 2014a: the beaten country leaves the draw after the personal cards.
local eliminate<const> = function(match)
	match.cup.excluded[match.teams[1-match.cup.side].id]=true
end

-- The completed fixture keeps its round for the result card. Match that
-- immutable round so a qualification cannot cascade through several draws.
local format<const> = function(matches)
	local rules<const> = {}
	for round=1,matches-1 do
		rules[round]={
			on='cup.qualified',when_event={equals={round=round}},
			set={{key='round',value=round+1}},
			apply={{op='eliminate'}},
		}
	end
	rules[matches]={
		on='cup.qualified',when_event={equals={round=matches}},
		set={{key='champion',value=true}},
	}
	local program<const>,filters<const> = progression.compile_program({
		rules=rules,filters={{{key='round',equals=matches}}},handlers={eliminate=eliminate},
	})
	return {program=program,final=filters[1]}
end

-- 3dd4 / 2f3a4 / 6e30: only qualification rolls a new pitch.
-- The result card still belongs to the previous round; the opponent
-- draw has already read the qualified round from progression.
local advance<const> = function(match)
	local draw<const>, goals<const> = match.result, match.score.goals
	local margin<const> = math.abs(goals[0] - goals[1])
	local level<const> = math.min(32, match.difficulty + 2 + math.min(8, margin))
	local turf = random(match) % 3
	if turf == match.turf then turf = (turf + 1) % 3 end
	return draw.next_team, draw.next_round, level, turf
end

-- A paid retry keeps the field, including when P2 took over the cup.
local retry<const> = function(match)
	local opponent<const> = match.teams[1 - match.cup.side]
	local minimum<const> = base_level + 2 * (match.round - 1)
	return opponent.id, match.round, math.max(minimum, match.difficulty - 4), match.turf
end

-- One to seven fixtures: numbered introductions followed by FINAL.
return {
	standard = format(7), format = format,
	field_level = field_level, advance = advance, retry = retry,
}
