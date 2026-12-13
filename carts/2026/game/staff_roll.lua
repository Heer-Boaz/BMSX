local apu<const> = require('cartlib/apu')
local music<const> = require('game/music')
local sound<const> = require('game/sound')
local credits<const> = require('content/credits')
local film<const> = require('game/ending_film')
local random<const> = require('game/random').advance
-- Music and film outlive the final page. The film owns the skip and fade.
local begin<const> = function(match,f)
	f.ending=1+random(match)%3
	match.timelines:register('credits',credits)
	film.begin(match,f)
end

local advance<const> = function(match,f,pressed)
	local tick<const> = f.age-f.start
	-- 27494 is a separate task: an action skips the film, it does not
	-- send 9E. 25db2 stops the score when the film actually retires.
	if tick==0 then
		sound.use_slots(music.ending.voices,15);music.band.start(music.ending,apu.sample_sequence())
	elseif tick==0x1374 then music.band.fade(apu.sample_sequence()) end
	if film.step(match,f,pressed) then music.band.stop();return true end
	if tick==0 then
		f.roll=match.timelines:play('credits',{target=f})
	elseif tick>0 and f.roll.playing then
		match.timelines:advance('credits')
	end
	return false
end
return {begin=begin,advance=advance}
