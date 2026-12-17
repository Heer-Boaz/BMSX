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
-- 27eb0 / 27ece: the line step changes by exactly eight per turn.
-- 1d236 publishes Y scroll a turn before X and the line step.
local opening<const> = 2
local projection<const> = function(start,head)
	if not start then return 0,0 end
	local delta<const> = (head-start)*8
	if start==opening then return 256-delta,100*math.max(0,248-delta) end
	return math.max(0,delta-8),112*delta
end
local departing<const> = function()
	key(lens,frame)
	frame=frame+32
end
local section<const> = function(id,y,pages)
	key(headings,{image=id,y=y,h=32})
	key(names,false)
	key(lens,false)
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
	departing()
end

key(headings,false)
key(names,false)
key(lens,false)
frame=opening
key(names,{image=rom.image_credit_project_addr,y=48,h=128})
key(lens,frame)
frame=frame+32
key(lens,false)
-- 27ece starts at +2 and yields 33 times including its zero step.
-- After the 300-turn hold, 27eb0 starts at +335.
frame=frame+1+300
departing()

-- 27cc0: alternate sweep directions in 32-pixel bands. Non-blue
-- captions keep their original palette throughout the pass.
local alternating<const> = {1,-1,1,-1,1}
local first_line<const> = {1,0}
local labelled<const> = {0,1}
local cast<const> = {0,1,0,1}
section(rom.image_credit_planner_addr,64,{
	{image=rom.image_credit_planner_names_addr,glint=alternating,y=112,h=32,hold=252},
})
section(rom.image_credit_characters_addr,48,{
	{image=rom.image_credit_characters_a_addr,glint=alternating,y=96,h=96,hold=252},
	{image=rom.image_credit_characters_b_addr,glint=alternating,y=96,h=96,gap=1,hold=252},
})
section(rom.image_credit_software_addr,16,{
	{image=rom.image_credit_software_a_addr,glint=alternating,y=48,h=160,hold=252},
	{image=rom.image_credit_software_b_addr,glint={0,0,1,-1},y=48,h=128,gap=1,hold=252},
})
section(rom.image_credit_design_addr,48,{
	{image=rom.image_credit_design_names_addr,glint=alternating,y=80,h=64,hold=252},
})
section(rom.image_credit_sound_addr,64,{
	{image=rom.image_credit_sound_names_addr,glint=first_line,y=112,h=64,hold=252},
})
section(rom.image_credit_hardware_addr,64,{
	{image=rom.image_credit_hardware_names_addr,glint=alternating,y=112,h=32,hold=252},
})
section(rom.image_credit_cast_addr,32,{
	{image=rom.image_credit_players_addr,glint=labelled,y=80,h=64,hold=253},
	{image=rom.image_credit_manager_addr,glint={0,1,-1},y=80,h=96,hold=253},
	{image=rom.image_credit_officials_addr,glint=cast,y=64,h=128,hold=253},
	{image=rom.image_credit_medics_addr,glint=cast,y=64,h=128,hold=252},
	{image=rom.image_credit_stunt_addr,glint=labelled,y=80,h=64,gap=1,hold=252},
})
section(rom.image_credit_assistant_addr,64,{
	{image=rom.image_credit_assistant_names_addr,glint=alternating,y=112,h=32,hold=252},
})
section(rom.image_credit_director_addr,48,{
	{image=rom.image_credit_director_names_addr,glint=first_line,y=96,h=64,hold=252},
})
key(headings,false)
key(names,false)
key(lens,false)
-- 27C14 / 27C38: both closing rows enter with the alternating
-- scanlines of a name page, but neither starts a palette sweep.
frame=frame+2
key(headings,{image=rom.image_credit_presented_by_addr,y=64,h=32,start=frame})
frame=frame+254
key(names,{image=rom.image_credit_publisher_addr,x=32,y=112,w=112,h=32,start=frame})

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
		{kind='value',interpolation='step',path={'result','lens_start'},keys=lens},
		{kind='value',interpolation='linear',path={'result','heading_step'},keys=heading_step},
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
	roll = roll, projection = projection,
	opening = {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(exchange.frame_count),
		-- 25D54: the three films share the twenty-turn field exposure.
		tracks = {{kind='value',interpolation='step',path={'whiteout'},keys={
			{frame=0,value=8},{frame=39,value=6},{frame=59,value=5},{frame=79,value=4},
			{frame=99,value=3},{frame=119,value=2},{frame=139,value=1},{frame=158,value=0},
		}}},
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
