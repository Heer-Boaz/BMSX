local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')

-- The referee and the PK menu run independently. A decision replaces
-- the waiting pose only once the unselected label has folded away.
local portrait<const> = {'result','portrait'}
return {
	approach = {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(32),
	},
	show_watch = {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(2),
	},
	unfold = {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(16),
		apply = function(match, frame)
			match.result.open_scale = 16 * (frame + 1)
		end,
	},
	choose = {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(600),
		apply = function(match, frame)
			match.result.border_phase = frame % 7
		end,
	},
	fold = {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(16),
		apply = function(match, frame)
			match.result.other_scale = 241 - 16 * frame
		end,
	},
	wait={
		phase='physical',clock_source=clock_source.manual,playback_mode='loop',
		frames=timeline.range(220),
		tracks={{kind='value',interpolation='step',path=portrait,keys={
			{frame=0,value=0},{frame=170,value=1},
		}}},
	},
	refused={
		phase='physical',clock_source=clock_source.manual,frames=timeline.range(109),
		tracks={{kind='value',interpolation='step',path=portrait,keys={
			{frame=0,value=2},{frame=5,value=3},{frame=10,value=4},{frame=15,value=5},
		}}},
	},
	-- E7F2: a normal extension skips the 16+2 field transition.
	extend = { frame_count = 180 },
	accepted={
		phase='physical',clock_source=clock_source.manual,frames=timeline.range(198),
		apply=function(match,frame)
			-- The paid PK cut flashes once, then ramps up at full speed.
			if frame>=179 and match.result.choice==0 then
				match.whiteout=frame==179 and 8 or math.min(8,frame-180)
			end
		end,
		tracks={
			{kind='value',interpolation='step',path=portrait,keys={
				{frame=0,value=0},{frame=120,value=6},{frame=140,value=7},
			}},
			{kind='event',keys={
				{frame=0,event='continue_accepted',direction='forward'},
				{frame=140,event='continue_whistle',direction='forward'},
			}},
		},
	},
}
