local record<const> = function(series,scored)
	local index<const> = series.kicks>=10 and series.kicks&1 or series.kicks
	series.marks[index]=scored and 0 or 1
	if scored then
		if series.kicks&1==0 then series.first_goals=series.first_goals+1
		else series.second_goals=series.second_goals+1 end
	end
end

-- 2ccb0: after an odd attempt the first side has one fewer kick
-- remaining. In sudden death both sides must finish their attempt.
local complete<const> = function(series)
	local kicks<const> = series.kicks+1
	series.kicks=kicks
	local lead<const> = series.first_goals-series.second_goals
	if kicks<10 then
		local second_left<const> = 5-(kicks>>1)
		local first_left<const> = second_left-(kicks&1)
		if lead<=second_left and -lead<=first_left then return false end
	elseif kicks&1~=0 then
		return false
	elseif lead==0 then
		if series.versus then return true end -- 2cc34: neither side qualifies
		series.first_goals,series.second_goals=0,0
		series.marks[0],series.marks[1]=nil,nil
		for i=2,9 do series.marks[i]=2 end
		return false
	end
	series.winning_side=lead>0 and series.first_side or 1-series.first_side
	for i=kicks,9 do series.marks[i]=2 end
	return true
end

return {record=record,complete=complete}
