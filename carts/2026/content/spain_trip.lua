local rom<const> = require('bmsx/assets')
local timeline<const> = require('cartlib/timeline/timeline')
local clock<const> = require('cartlib/timeline/clock_source')

-- Dock stage, 320 x 224. The sack is part of Piet's cel. Its mouth is
-- 78 pixels from the left, its front lip is at deck Y - 42.
local whistle<const>, point<const> = 23, 44
local open<const>, leap<const>, land<const> = 88, 95, 122
local tie<const>, lift<const>, run<const> = 153, 183, 205
local stride<const>, steps<const> = 6, 10
local exit<const> = run + steps * stride
local sack_x<const> = 174
local events<const> = {
	{frame=whistle, event='coach_whistle', direction='forward'},
	{frame=leap, event='sack_leap', direction='forward'},
	{frame=land, event='sack_landing', direction='forward'},
	{frame=tie, event='sack_tied', direction='forward'},
	{frame=lift, event='sack_lift', direction='forward'},
}

local poses<const> = {
	{frame=0, value=rom.image_spanje_rennen_addr},
	{frame=open, value=rom.image_spanje_open_addr},
	{frame=tie, value=rom.image_spanje_dicht_addr},
	{frame=lift, value=rom.image_spanje_tillen_addr},
}
local stride_y<const> = {
	{frame=0, value=86}, {frame=54, value=86},
	{frame=60, value=79}, {frame=66, value=88}, {frame=72, value=79},
	{frame=78, value=88}, {frame=83, value=81}, {frame=open, value=90},
	{frame=land-1, value=90}, {frame=land+1, value=97}, {frame=land+6, value=90},
	{frame=tie-1, value=90}, {frame=tie, value=87}, {frame=tie+4, value=90},
	{frame=lift-1, value=90}, {frame=lift, value=86}, {frame=lift+9, value=92},
	{frame=lift+16, value=82},
}
-- Lay out the running cycle once, including the audible footfalls.
for step = 0, steps - 1 do
	local start<const> = run + step * stride
	local airborne<const> = step % 2 == 0
	poses[#poses+1] = { frame=start, value=airborne and rom.image_spanje_pas_a_addr or rom.image_spanje_pas_b_addr }
	stride_y[#stride_y+1] = { frame=start, value=airborne and 84 or 87 }
	stride_y[#stride_y+1] = { frame=start+3, value=airborne and 77 or 90 }
	if not airborne then events[#events+1] = {frame=start+3, event='sack_step', direction='forward'} end
end

return {
	phase = 'physical', clock_source = clock.manual, frames = timeline.range(exit+11),
	tracks = {
		{kind='event', keys=events},
		-- Establish the passenger first, then bring in the coach and
		-- stamp the ticket on his whistle. Each beat fits a cold upload.
		{kind='value', interpolation='step', path={'ticket'}, keys={
			{frame=0,value=false}, {frame=whistle,value=true},
		}},
		{kind='value', interpolation='step', path={'coach'}, keys={
			{frame=0, value=rom.image_spanje_armen_addr},
			{frame=whistle, value=rom.image_spanje_fluit_addr},
			{frame=point, value=rom.image_spanje_wijs_addr},
			{frame=tie+8, value=rom.image_spanje_armen_addr},
			{frame=run, value=rom.image_spanje_wijs_addr},
		}},
		{kind='value', interpolation='linear', path={'coach_x'}, keys={
			{frame=0,value=-112}, {frame=4,value=-112}, {frame=15,value=5}, {frame=19,value=0},
			{frame=whistle,value=0}, {frame=whistle+2,value=-4}, {frame=whistle+7,value=0},
			{frame=point-2,value=-4}, {frame=point+1,value=10}, {frame=point+7,value=1},
			{frame=run-1,value=1}, {frame=run+3,value=10}, {frame=run+9,value=1},
		}},
		{kind='value', interpolation='step', path={'guest'}, keys={
			{frame=0,value=rom.image_spanje_speler_addr},
			{frame=whistle+1,value=rom.image_spanje_schrik_addr},
			{frame=leap,value=rom.image_spanje_sprong_addr},
			{frame=land,value=rom.image_spanje_schrik_addr},
			{frame=tie,value=0},
		}},
		{kind='value', interpolation='linear', path={'guest_x'}, keys={
			{frame=0,value=237}, {frame=whistle,value=237}, {frame=whistle+6,value=257},
			{frame=whistle+13,value=249}, {frame=leap-1,value=249}, {frame=leap+15,value=sack_x+6},
			{frame=leap+22,value=sack_x},
		}},
		-- Two beats: disappear below the rim, then steal one last look.
		{kind='value', interpolation='linear', path={'guest_y'}, keys={
			{frame=0,value=79}, {frame=whistle,value=79}, {frame=whistle+5,value=64}, {frame=whistle+12,value=79},
			{frame=leap-4,value=79}, {frame=leap-1,value=85}, {frame=leap+4,value=35},
			{frame=leap+9,value=9}, {frame=leap+13,value=5}, {frame=leap+17,value=11},
			{frame=leap+21,value=42}, {frame=leap+24,value=85}, {frame=land,value=153},
			{frame=land+6,value=153}, {frame=land+12,value=111}, {frame=tie-6,value=111},
			{frame=tie-1,value=154},
		}},
		{kind='value', interpolation='linear', path={'guest_size'}, keys={
			{frame=0,value=112}, {frame=leap+16,value=112}, {frame=land,value=74},
		}},
		{kind='value', interpolation='step', path={'rim'}, keys={
			{frame=0,value=224}, {frame=leap+12,value=150},
		}},
		{kind='value', interpolation='step', path={'piet'}, keys=poses},
		{kind='value', interpolation='linear', path={'piet_y'}, keys=stride_y},
		-- The closed sack squirms before Piet swings it onto his back.
		{kind='value', interpolation='linear', path={'piet_x'}, keys={
			{frame=0,value=-112}, {frame=54,value=-112}, {frame=open-5,value=104},
			{frame=open,value=sack_x-78}, {frame=tie,value=sack_x-78},
			{frame=tie+4,value=93}, {frame=tie+7,value=100}, {frame=tie+10,value=92},
			{frame=tie+13,value=99}, {frame=tie+16,value=96}, {frame=tie+22,value=96},
			{frame=tie+24,value=90}, {frame=tie+27,value=101}, {frame=lift-1,value=96},
			{frame=lift,value=sack_x-40}, {frame=run-1,value=143},
			{frame=run,value=159}, {frame=exit,value=332},
		}},
	},
}
