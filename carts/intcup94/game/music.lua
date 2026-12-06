local apu<const> = require('cartlib/apu')
local rom<const> = require('cartlib/rom_dir')
local player<const> = require('game/music_player')
local score<const> = function(stem,first)
	local addr<const> = rom.resource('ic_'..stem..'_music').addr
	local h<const>: *u32 = addr
	return {addr=addr,bank=apu.source(rom.audio('ic_'..stem..'_keys')),voices=h[7],first=first}
end
local selection<const> = score('selection',0)
return {band=player.new(selection.voices),announcer=player.new(2),
        selection=selection,foul=score('foul',0),exit=score('exit',0),
        goal=score('goal',0),goal2=score('goal2',0),goal_call=score('goal_call',8),
        even_goal=score('even_goal',10),super_goal=score('super_goal',10)}
