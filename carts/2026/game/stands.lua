local rom<const> = require('bmsx/assets')
local enabled<const> = require('game/sound').enabled
local apu<const> = require('cartlib/apu')
local mixer<const> = require('audio/mixer')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')
local samples<const>: *word = apu.sample_sequence
local ticks<const>: *u32 = rom.bin_ic_stand_ticks_addr
local words<const>: *u16 = rom.bin_ic_stand_mix_addr

-- EN sequence numbers are independent of the commands selecting their mix.
local field<const>, play<const>, cheer<const>, break_in_play<const> = 0x2c, 0x2d, 0x2e, 0x2f
local ambience<const>, applause<const>, reaction<const> = 0x3c, 0x3d, 0x3e
local field_play<const>, goal_swell<const> = 0x6b, 0x3f
local presets<const> = {}
for offset = 0, rom.bin_ic_stand_mix_len // 2 - 1, 4 do
	local cue<const> = words[offset]
	if enabled(cue) then presets[cue] = offset end
end

-- One manual frame per attack, not per PCM sample. Read absolute deadlines
-- from ROM: the last timestamp is E9, the natural end of the Timeline.
local attack<const> = function(strip, frame)
	if frame ~= 0 then mixer.stop(strip) end
	mixer.note(strip, mixer.crowd, strip.due, strip.patch, 0, strip.gain, 0x40004000, strip.limit)
	strip.due = strip.origin + ticks[strip.first + frame + 1]
end

local channels<const> = {}
for seq = field, break_in_play do
	local first<const> = ticks[seq - field]
	local limit<const> = seq == break_in_play and rom.bin_ic_stand_ticks_len // 4 or ticks[seq - field + 1]
	-- Exclude E9 and the directory terminator from the attack count.
	channels[seq] = {
		clock_source = clock.manual, frames = timeline.range(limit - first - 2), apply = attack,
	}
end

local bind<const> = function(match)
	local strips<const> = {}
	match.stands = strips
	for seq = field, break_in_play do
		local strip<const> = {mask = 0, first = ticks[seq - field]}
		strip.playback = match.timelines:register(seq, channels[seq], {target = strip})
		strips[seq] = strip
	end
end

local finished<const> = function(match, strip)
	mixer.stop(strip)
end

local deferred<const> = {snap_to_start = false}
local start<const> = function(match, cue)
	local offset<const> = presets[cue]
	if not offset then return end
	local seq<const> = words[offset + 1]
	local strip<const> = match.stands[seq]
	mixer.stop(strip)
	strip.patch, strip.gain = words[offset + 3], words[offset + 2]
	strip.origin = *samples
	strip.due = strip.origin + ticks[strip.first]
	match.timelines:play(seq, deferred, finished, strip)
end

local stop<const> = function(match, seq)
	local strip<const> = match.stands[seq]
	if strip.playback.playing then
		match.timelines:stop(seq)
		mixer.stop(strip)
	end
end

local silence<const> = function(match)
	for seq = field, break_in_play do stop(match, seq) end
end

local update<const> = function(match, limit)
	for seq = field, break_in_play do
		local strip<const> = match.stands[seq]
		if strip.playback.playing and limit - strip.due >= 0 then
			strip.limit = limit
			match.timelines:advance(seq)
		end
	end
end

-- 7f7e: the ball task changes both gains only on entering another fifth.
local zone<const> = function(match)
	local fifth<const> = math.min(math.abs(match.ball.x // 65536), 0x19fe) // 0x533
	if match.stand_zone == fifth then return end
	match.stand_zone = fifth
	for bank = 0, 1 do
		local offset<const> = presets[0x6d + 5 * bank + fifth]
		if offset then
			local strip<const> = match.stands[words[offset + 1]]
			strip.gain = words[offset + 2]
			if strip.playback.playing then mixer.gain(strip, strip.gain, *samples) end
		end
	end
end

local opening<const> = function(match)
	start(match, ambience); start(match, field_play) -- 3ba6, 3bb0
end
local interruption<const> = function(match)
	start(match, ambience); stop(match, play); start(match, reaction) -- 123be / 175e4 / 1765c / 176fc / 17d32
end
local resume<const> = function(match)
	stop(match, break_in_play); start(match, field_play) -- 17a6c
end

return {
	bind=bind, start=start, stop=stop, silence=silence, update=update, zone=zone,
	opening=opening, interruption=interruption, resume=resume,
	ambience=ambience, applause=applause, reaction=reaction, field_play=field_play, goal_swell=goal_swell,
	field=field, play=play, cheer=cheer, break_in_play=break_in_play,
}
