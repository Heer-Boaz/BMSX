local wide_orbit<const> = { speed = 26, control = 2, clockwise_side = 1 }
-- Each routine casts the existing player actions. Marks are relative to
-- the scoring side. The two sideline duets also work without a partner.
return {
	own_goal = { support = '/wander', defenders = '/defeated/watch', camera = 'closeup' },
	late_lead = {
		lead = '/late_lead', support = '/drift', camera = 'closeup', encore = true,
	},
	slide = {
		lead = '/run_to_mark', mark_x = -512, mark_y = 0x1400, finish = '/slide',
		support = '/close_in', orbit = { speed = 20, control = 0x308, clockwise_side = 0, face_mark = true },
		camera = 'closeup',
	},
	solo = {
		lead = '/run_to_mark', mark_x = 0, mark_y = 0x1600, finish = '/solo',
		support = '/circle', orbit = wide_orbit,
		camera = 'closeup',
	},
	quartet = {
		lead = '/sideline', finish = '/quartet', support = '/follow',
		quartet = true, camera = 'closeup',
	},
	jumping = {
		lead = '/sideline', finish = '/duet', support = '/follow',
		duet = 'jump', camera = 'sideline', orbit = wide_orbit,
	},
	running = {
		lead = '/sideline', finish = '/duet', support = '/follow',
		duet = 'wave', camera = 'sideline', orbit = wide_orbit,
	},
	lineup = {
		lead = '/lineup', support = '/lineup', camera = 'closeup',
		straight_return = true, encore = true,
	},
}
