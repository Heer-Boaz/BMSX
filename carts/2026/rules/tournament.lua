local progression<const> = require('cartlib/progression')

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

-- One to seven fixtures: numbered introductions followed by FINAL.
return {standard=format(7),format=format}
