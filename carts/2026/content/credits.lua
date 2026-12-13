local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')

-- A section keeps its heading while its names change. Durations are
-- relative, so adding a page moves all subsequent cuts and zooms.
local headings<const>,names<const>,lens<const> = {},{},{}
local frame=0
local key<const> = function(track,value)
	track[#track+1]={frame=frame,value=value}
end
local section<const> = function(id,y,pages)
	key(headings,{image=id,y=y,h=32})
	key(names,false)
	key(lens,0)
	frame=frame+33
	for i=1,#pages do
		local page<const> = pages[i]
		if page.gap then
			key(names,false)
			frame=frame+page.gap
		end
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
key(names,{image='credit_project',y=48,h=128})
key(lens,256)
frame=frame+32
key(lens,0)
frame=frame+300
local release<const> = frame+1
key(lens,0)
frame=frame+32
key(lens,256)
frame=frame+1

section('credit_planner',64,{
	{image='credit_planner_names',y=112,h=32,hold=252},
})
section('credit_characters',48,{
	{image='credit_characters_a',y=96,h=96,hold=252},
	{image='credit_characters_b',y=96,h=96,gap=1,hold=252},
})
section('credit_software',16,{
	{image='credit_software_a',y=48,h=160,hold=252},
	{image='credit_software_b',y=48,h=128,gap=1,hold=252},
})
section('credit_design',48,{
	{image='credit_design_names',y=80,h=64,hold=252},
})
section('credit_sound',64,{
	{image='credit_sound_names',y=112,h=64,hold=252},
})
section('credit_hardware',64,{
	{image='credit_hardware_names',y=112,h=32,hold=252},
})
section('credit_cast',32,{
	{image='credit_players',y=80,h=64,hold=253},
	{image='credit_manager',y=80,h=96,hold=253},
	{image='credit_officials',y=64,h=128,hold=253},
	{image='credit_medics',y=64,h=128,hold=252},
	{image='credit_stunt',y=80,h=64,gap=1,hold=252},
})
section('credit_assistant',64,{
	{image='credit_assistant_names',y=112,h=32,hold=252},
})
section('credit_director',48,{
	{image='credit_director_names',y=96,h=64,hold=252},
})
key(headings,false)
key(names,false)
key(lens,0)
frame=frame+2
key(headings,{image='credit_presented_by',y=64,h=32})
frame=frame+254

return {
	phase='physical',clock_source=clock_source.manual,frames=timeline.range(frame+1),
	tracks={
		{kind='value',interpolation='step',path={'heading'},keys=headings},
		{kind='value',interpolation='step',path={'names'},keys=names},
		{kind='value',interpolation='linear',path={'credit_zoom'},keys=lens},
		{kind='value',interpolation='step',path={'pivot_y'},keys={
			{frame=0,value=100},{frame=release,value=112},
		}},
		{kind='value',interpolation='step',path={'publisher'},keys={
			{frame=0,value=false},{frame=frame,value=true},
		}},
	},
}
