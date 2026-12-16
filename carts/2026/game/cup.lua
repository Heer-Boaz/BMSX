local cabinet<const> = require('rules/cabinet')
local progression<const> = require('cartlib/progression')
local tournament_rules<const> = require('rules/tournament')
local rolls<const> = require('game/random')
local random<const> = rolls.advance
local world<const>: *u8 = require('bmsx/assets').bin_ic_cup_addr

local controls<const> = require('game/controls')
local new<const> = function(country,member,port,format)
	local competition<const> = format or tournament_rules.standard
	local pads<const> = {[0]=controls.pad(0),controls.pad(1)}
	controls.admit(pads[port])
	pads[port].side=port;pads[port].member=member
	return {
		country=country,side=port,pads=pads,excluded={[country]=true},
		invader_rate=cabinet.invader_rate,invader_points=0,injury_fouls=0,
		special_menu=cabinet.special_menu,format=competition,
		seconds_per_credit=cabinet.seconds_per_credit,winner_stays=cabinet.winner_stays,
		progression=progression.new_state(competition.program),
	}
end

-- A paid continue or a shootout can transfer the cup to the other side.
local represent<const> = function(match,side)
	local season<const> = match.cup
	season.side=side
	season.country=match.teams[side].id
	season.excluded[season.country]=true
end

-- 8730/8774: the attract controller draws its two distinct countries
-- and round before the first paid screen. Do not prescribe its exit seed.
local attract_draw<const> = function(state)
	local a,b
	repeat
		local pair<const> = rolls.longword(state)
		a=((pair>>16)*40)>>16;b=((pair&65535)*40)>>16
	until a~=b and world[a]~=255 and world[b]~=255
	rolls.longword(state)
end

-- 1f868..1f8ee. Both paid sides are already known in versus. With
-- one human side the CPU rejects missing World entries and the chosen team.
local first_opponent<const> = function(state,home)
	local away
	repeat away=world[random(state)%40] until away~=255 and away~=home
	return away
end

-- 20536 takes ONE random word; it walks the cabinet's country list, it
-- does not shuffle sixteen countries or manufacture a fixed bracket.
local draw_countries<const> = function(match)
	local deck<const> = {}
	local index=random(match)%40
	local count=0
	while count<16 do
		local country<const> = world[index]
		if country~=255 and not match.cup.excluded[country] then
			deck[count]=country
			count=count+1
		end
		index=(index+1)%40
	end
	match.result.deck=deck
end

return {attract_draw=attract_draw,first_opponent=first_opponent,new=new,represent=represent,draw_countries=draw_countries}
