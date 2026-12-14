local timeline<const> = require('cartlib/timeline/timeline')
local clock_source<const> = require('cartlib/timeline/clock_source')

-- One manual clock for the watch and the PK menu. Changing the menu
-- does not restart the idle animation. Only a decision replaces it.
local portrait<const> = {'result','portrait'}
return {
	approach = {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(32),
	},
	fold = {
		phase = 'physical', clock_source = clock_source.manual, frames = timeline.range(16),
		apply = function(match, frame)
			match.result.fold_scale = 241 - 16 * frame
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
	accepted={
		phase='physical',clock_source=clock_source.manual,frames=timeline.range(198),
		tracks={
			{kind='value',interpolation='step',path=portrait,keys={
				{frame=0,value=0},{frame=120,value=6},{frame=140,value=7},
			}},
			{kind='event',keys={{frame=140,event='continue_whistle',direction='forward'}}},
		},
	},
}
