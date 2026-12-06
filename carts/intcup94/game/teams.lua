local rom<const> = require('cartlib/rom_dir')
local base<const> = rom.resource('ic_teams').addr
local cup<const> = rom.resource('ic_cup').addr

-- dc54 selects one of two starting elevens. daaa/db9c/dc14 first
-- apply the country's strengths, then the member or current CPU level.
-- These are resolved once when the match, not a player turn, starts.
local select<const> = function(id,side,member,difficulty)
	local record<const>: *u16 = base+20*id
	local raw<const>: *u8 = base+20*id+12
	local tune<const>: *u8 = side==0 and cup+40+7*member or cup+96+5*difficulty
	local speed<const> = (tune[2]~128)-128
	-- db14/dbb8: field byte +31 selects the neutral B technique at a466.
	return {duel_level=side==0 and (3+tune[5])&255 or 3,ref_exempt=side==0 and tune[3]~=0,fouls=0,dismissals=0,id=id,formation=base+record[side],reverse=base+record[1-side],
		lanes=base+record[2],receivers=base+record[3],attack=record[4],defend=record[5],
		walk=(raw[2]+speed)&255,dribble=(raw[3]+speed)&255,challenge=(raw[4]+tune[3])&255,
		catch=(raw[5]+tune[4])&255,keeper_walk=(raw[2]-5+(side==0 and speed or speed//2))&255,coach=raw[7]}
end
return {select=select}
