local roster<const> = require('cartlib/rom_dir').resource('ic_player_info').addr
-- Each match owns one FIX presentation. 2a148 writes these values once;
-- a late join, possession switch or change of stats does not edit the text.
local publish<const> = function(m,a)
	local p<const> = m.score.info
	local team<const> = m.teams[a.side].id
	p.country=roster+146*team
	if a.captain then
		p.name=roster+40*146+13*(2*a.captain.member+(team==20 and 1 or 0))
	else p.name=p.country+3+13*a.role end
	p.shirt=(11-a.role)&255;p.goals=a.goals;p.fouls=a.fouls
	p.issue=p.issue+1
end
return {publish=publish,labels=roster+40*146+16*13}
