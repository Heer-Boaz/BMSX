local rom<const> = require('bmsx/assets')
local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')

-- A section keeps its heading while its names change. Durations are
-- relative, so adding a page moves all subsequent cuts and zooms.
local headings<const>,names<const>,lens<const> = {},{},{}
local heading_step<const> = {{frame=0,value=0}}
local frame=0
local key<const> = function(track,value)
	track[#track+1]={frame=frame,value=value}
end
local section<const> = function(id,y,pages)
	key(headings,{image=id,y=y,h=32})
	key(names,false)
	key(lens,0)
	-- 27e78: incoming headings advance vertically from 4/128 to
	-- 128/128 in 32 turns. The horizontal step stays at unity.
	heading_step[#heading_step+1]={frame=frame-1,value=0}
	frame=frame+31
	key(heading_step,32)
	frame=frame+1
	key(heading_step,0)
	frame=frame+1
	for i=1,#pages do
		local page<const> = pages[i]
		if page.gap then
			key(names,false)
			frame=frame+page.gap
		end
		page.start=frame
		key(names,page)
		frame=frame+page.hold
	end
	-- The outgoing zoom begins on the sample after the last hold.
	lens[#lens+1]={frame=frame-1,value=0}
	frame=frame+32
	lens[#lens+1]={frame=frame-1,value=256}
end

key(headings,false)
key(names,false)
key(lens,256)
frame=frame+2
key(names,{image=rom.image_credit_project_addr,y=48,h=128})
key(lens,256)
frame=frame+32
key(lens,0)
-- The PF zoom is visible on the exposure following its write.
-- The introductory zoom already has its unity sample at frame 34.
frame=frame+1+300
local release<const> = frame+1
key(lens,0)
frame=frame+32
key(lens,256)
frame=frame+1

section(rom.image_credit_planner_addr,64,{
	{image=rom.image_credit_planner_names_addr,y=112,h=32,hold=252},
})
section(rom.image_credit_characters_addr,48,{
	{image=rom.image_credit_characters_a_addr,y=96,h=96,hold=252},
	{image=rom.image_credit_characters_b_addr,y=96,h=96,gap=1,hold=252},
})
section(rom.image_credit_software_addr,16,{
	{image=rom.image_credit_software_a_addr,y=48,h=160,hold=252},
	{image=rom.image_credit_software_b_addr,y=48,h=128,gap=1,hold=252},
})
section(rom.image_credit_design_addr,48,{
	{image=rom.image_credit_design_names_addr,y=80,h=64,hold=252},
})
section(rom.image_credit_sound_addr,64,{
	{image=rom.image_credit_sound_names_addr,y=112,h=64,hold=252},
})
section(rom.image_credit_hardware_addr,64,{
	{image=rom.image_credit_hardware_names_addr,y=112,h=32,hold=252},
})
section(rom.image_credit_cast_addr,32,{
	{image=rom.image_credit_players_addr,y=80,h=64,hold=253},
	{image=rom.image_credit_manager_addr,y=80,h=96,hold=253},
	{image=rom.image_credit_officials_addr,y=64,h=128,hold=253},
	{image=rom.image_credit_medics_addr,y=64,h=128,hold=252},
	{image=rom.image_credit_stunt_addr,y=80,h=64,gap=1,hold=252},
})
section(rom.image_credit_assistant_addr,64,{
	{image=rom.image_credit_assistant_names_addr,y=112,h=32,hold=252},
})
section(rom.image_credit_director_addr,48,{
	{image=rom.image_credit_director_names_addr,y=96,h=64,hold=252},
})
key(headings,false)
key(names,false)
key(lens,0)
frame=frame+2
key(headings,{image=rom.image_credit_presented_by_addr,y=64,h=32})
frame=frame+254

-- 27494: the score outlives the last page. Its fade still fires if a
-- player has already started dimming the picture.
local music_fade<const>, coda<const> = 4980, 540
local roll<const> = {
	phase='physical', clock_source=clock_source.manual, frames=timeline.range(music_fade+coda+1),
	tracks={
		{kind='event',keys={
			{frame=0,event='credits_roll',direction='forward'},
			{frame=music_fade,event='credits_fade',direction='forward'},
		}},
		{kind='value',interpolation='step',path={'result','heading'},keys=headings},
		{kind='value',interpolation='step',path={'result','names'},keys=names},
		{kind='value',interpolation='linear',path={'result','credit_zoom'},keys=lens},
		{kind='value',interpolation='linear',path={'result','heading_step'},keys=heading_step},
		{kind='value',interpolation='step',path={'result','pivot_y'},keys={
			{frame=0,value=100},{frame=release,value=112},
		}},
		{kind='value',interpolation='step',path={'result','publisher'},keys={
			{frame=0,value=false},{frame=frame,value=true},
		}},
	},
}

-- 27220/2730a: eight light levels, eight exposures each. A cut inherits
-- the unfinished hold of the current level, not a fresh eight ticks.
local ceremony<const>, exchange<const> = { frame_count = 218 }, { frame_count = 222 }
local levels<const>, hold<const> = 8, 8
local duration<const> = levels * hold
local cut<const> = {}
for delay=0,hold-1 do
	cut[delay] = { params = delay, frame_count = duration + delay }
end

return {
	roll = roll,
	opening = {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(exchange.frame_count),
	},
	lead_in = { ceremony, ceremony, exchange },
	medal_hold = {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(50),
	},
	dim_field = {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(duration),
		apply = function(match, frame)
			match.result.field_light = levels - 1 - frame // hold
		end,
	},
	dim_both = {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(duration + hold - 1),
		apply = function(match, frame, delay)
			local scene<const> = match.result
			local steps<const> = 1 + (frame - delay) // hold
			scene.credit_light = levels - steps
			scene.field_light = math.max(0, scene.cut_light - steps)
		end,
	},
	cut = cut, hold = hold, levels = levels,
}
