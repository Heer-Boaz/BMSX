local rom<const> = require('bmsx/assets')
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
key(names,{image=rom.image_credit_project_addr,y=48,h=128})
key(lens,256)
frame=frame+32
key(lens,0)
frame=frame+300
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
