local roster<const> = require('cartlib/rom_dir').resource('ic_player_info').addr
-- Each match owns one FIX presentation. 2a148 writes these values once;
-- a late join, possession switch or change of stats does not edit the text.
local publish<const> = function(match,footballer)
	local p<const> = match.score.info
	local team<const> = match.teams[footballer.side].id
	p.country=roster+146*team
	if footballer.captain then
		p.name=roster+40*146+13*(2*footballer.captain.member+(team==20 and 1 or 0))
	else p.name=p.country+3+13*footballer.role end
	p.shirt=(11-footballer.role)&255;p.goals=footballer.goals;p.fouls=footballer.fouls
	p.issue=p.issue+1
end
return {publish=publish,labels=roster+40*146+16*13}
