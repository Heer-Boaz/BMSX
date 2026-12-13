-- Keys are the values published by the three reaction timelines. An image
-- is resolved only on first use; a second seat reuses the same source.
local captains<const>,icons<const>,preview<const>,chosen<const> = {},{},{},{}
local steps<const> = {[8]='knockdown',[32]='hit',[56]='win',[104]='loss'}
for member=0,7 do
	local prefix<const> = 'captain_'..member..'_'
	icons[member]=prefix..'icon'
	preview[member]=prefix..'preview'
	chosen[member]=prefix..'chosen'
	captains[member]=prefix..'idle'
	for first,name in pairs(steps) do
		for i=0,2 do captains[first+i*8+member]=prefix..name..'_'..i end
	end
end

local coaches<const> = {}
local actions<const> = {'goal','two_down','celebrate','concede','disappointed'}
for kind=0,2 do
	local prefix<const> = 'coach_'..kind..'_'
	coaches[kind*16]=prefix..'kickoff'
	for i=1,#actions do
		for step=0,2 do coaches[kind*16+1+(i-1)*3+step]=prefix..actions[i]..'_'..step end
	end
end
local referee<const> = {[0]='referee_wait_0','referee_wait_1',
	'referee_refused_0','referee_refused_1','referee_refused_2','referee_refused_3',
	'referee_accepted_0','referee_accepted_1'}
return {captains=captains,icons=icons,preview=preview,chosen=chosen,coaches=coaches,referee=referee}
