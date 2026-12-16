require('tests/football_world')
local cabinet<const> = require('tests/cabinet_start')
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local penalties<const> = require('game/penalties')
local slide<const> = require('content/announcements').slide
local series<const> = require('rules/shootout')
local finish<const> = require('game/full_time')
local captains<const> = require('content/portraits').captains
local assets<const> = require('bmsx/assets')
local aem<const> = require('cartlib/aem')
-- 2ccb0: table addressed by completed kicks 6..10 and signed score difference.
-- 1 = second side, 2 = first side, FF = open a new pair on an equal score.
rodata decisions: u8[] = {
	1,0,0,0,0,0,2, 1,1,0,0,0,0,2, 1,1,0,0,0,2,2,
	1,1,1,0,0,2,2, 1,1,1,255,2,2,2
}

-- Entry at 3ee6. These two observations have the same regulation score
-- and random word. Only physical player switches differ from here onward.
local route<const> = function(played,wrong_way)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	m.score.goals[0],m.score.goals[1]=1,1
	m.rng=0x0d4a;finish.begin(m)
	m.tick=0x2dba+1-m.field_clock
	m.state_machines:transition_to('full_time:/penalties')
	local p<const> = m.shootout
	local captain<const> = m.cup.pads[0]
	local expected<const> = played and {0x100,0x100,0x200,0x200,0x200,0x200,0x200,0x200} or {0,1,1,2,2,3}
	local powers<const> = played and {112,111,111,111,111,76,111,58} or {32,58,32,58,32,70}
	local targets<const> = played and {4,1,4,5,4,0,4,2} or {0,1,0,6,0,5}
	local impacts<const> = played and {0x2ecd,0x30c0,0x3236,0x3429,0x359f,0x3774,0x38e9,0x3a8e} or {0x2fbd,0x318d,0x3471,0x3641,0x3925,0x3ac5}
	local results<const> = played and {0x2eef,0x30dd,0x3258,0x3446,0x35bb,0x3790,0x3905,0x3aab} or {0x3004,0x31b0,0x34b8,0x3664,0x396c,0x3ae8}
	local wanted<const> = played and 'qualified' or 'offer'
	for tick=0x2dbb,0x4000 do
		local keys=0
		if played then
			if p.kicks&1==0 then
				keys=1
				if not p.locked and p.power==108 then keys=17 end
			elseif m.ball.vx~=0 then keys=m.ball.vx>0 and 4 or 8 end
		elseif wrong_way and p.kicks&1==1 and m.ball.vx~=0 then
			keys=m.ball.vx>0 and 8 or 4
		end
		local before<const>,prior<const> = p.kicks,p.resolved
		match.advance(m,keys)
		-- World frames 12655..12719 and 13203..13267: both a
		-- miss and a goal use the same palette task across the cut.
		if not played then
			local age<const> = tick-(tick<0x32a1 and 0x307d or 0x32a1)
			if age==3 or age==68 then assert(m.whiteout==0)
			elseif age==4 or age==67 then assert(m.whiteout==1)
			elseif age==25 or age==50 then assert(m.whiteout==8)
			elseif age==51 then assert(m.whiteout==6)
			end
		end
		if p.kicks==#expected then assert(m.whiteout==0) end
		-- World 2.2O, 18da4: separate sway phases, including the run-up.
		if tick==0x2e39 then
			assert(p.shooter_pose==0x1552 and p.goalkeeper.penalty.sprite==0x1563)
		elseif tick==0x2e3c then
			assert(p.shooter_pose==0x1551 and p.goalkeeper.penalty.sprite==0x1563)
		elseif tick==0x2e3d then
			assert(p.goalkeeper.penalty.sprite==0x1564)
		elseif played and tick==0x2ebd then
			assert(p.shooter_pose==0x1554 and p.goalkeeper.penalty.sprite==0x1563)
		end
		-- 2d234: the locking turn still submits the 110-unit bar.
		if played and tick==0x2e9f then
			assert(p.locked and p.power==112 and p.fill==110 and p.show_prompts)
			assert(not aem.current('sfx',assets.audio_cue_2a))
		elseif played and tick>=0x2ea0 and tick<=0x2eef then
			assert(not p.show_prompts and p.power==112 and p.fill==(tick&1)*112)
			if tick==0x2ea0 then
				assert(aem.current('sfx',assets.audio_cue_2a),'maximum penalty power')
				aem.stop('sfx')
			elseif tick<=0x2ecd then
				assert(not aem.current('sfx',assets.audio_cue_2a))
			end
		end
		if p.flight_age==1 and p.resolved==0 then
			if p.power<112 then assert(not aem.current('sfx',assets.audio_cue_2a)) end
			local i<const> = p.kicks+1
			assert(p.power==powers[i] and p.target==targets[i],'strike '..i..' '..tick..' '..p.power..' '..p.target)
			assert(tick==impacts[i],'impact '..i..' '..tick..' expected '..impacts[i])
		end
		if prior==0 and p.resolved~=0 then
			-- The unopposed CPU shots reach opposite corners. Both sides
			-- must bring the net into view before the impact pose is shown.
			if not played and p.resolved==penalties.scored then
				assert(p.net==p.target and m.scroll_y==24)
				assert(m.scroll_x==(p.target==6 and -16 or 80))
			end
			assert(tick==results[p.kicks+1],'result '..p.kicks..' '..tick..' expected '..results[p.kicks+1])
		end
		-- World HUD, frames 12315..12345 (goal), 12765 (save)
		-- and 12532..12556 (weak miss). The next pair opens neutral.
		if played then
			if tick==0x2f2c or tick==0x30ee then assert(captain.portrait==0)
			elseif tick==0x2f2d or tick==0x2f4b or tick==0x30ef then
				assert(captains[captain.portrait]==assets.image_captain_0_win_0_addr)
			elseif tick==0x2f37 then assert(captains[captain.portrait]==assets.image_captain_0_win_1_addr)
			elseif tick==0x2f39 then assert(captains[captain.portrait]==assets.image_captain_0_win_2_addr)
			end
		else
			if tick==0x3005 then assert(captain.portrait==0)
			elseif tick==0x3006 or tick==0x301e then assert(captains[captain.portrait]==assets.image_captain_0_loss_0_addr)
			elseif tick==0x3012 then assert(captains[captain.portrait]==assets.image_captain_0_loss_1_addr)
			elseif tick==0x3016 then assert(captains[captain.portrait]==assets.image_captain_0_loss_2_addr)
			end
		end
		-- 18d50: landing positions include the fractional word of D2.
		local keeper<const> = p.goalkeeper.penalty
		if played then
			if tick==0x2efc then assert(keeper.sprite==0x1581 and keeper.x==0x4760000)
			elseif tick==0x30e7 then assert(keeper.sprite==0x157f)
			elseif tick==0x30e8 then assert(keeper.sprite==0x1580)
			elseif tick==0x30fa then assert(keeper.sprite==0x1581 and keeper.x==0x6b3ac82)
			elseif tick==0x3102 then assert(keeper.sprite==0x1582)
			elseif tick==0x310a then assert(keeper.sprite==0x1583)
			elseif tick==0x3455 then assert(keeper.sprite==0x1571 and keeper.x==0x713f7b9)
			elseif tick==0x3465 then assert(keeper.sprite==0x1572) end
		elseif not wrong_way then
			if tick==0x31c5 then assert(keeper.sprite==0x1565)
			elseif tick==0x31dd then assert(keeper.sprite==0x1563)
			elseif tick>=0x31ed and tick<=0x3220 then
				assert(keeper.sprite==0x158f+((tick-0x31ed)>>3))
			end
		end
		-- 19068 / 187f8: a save holds on the human keeper. A miss
		-- against the CPU returns to the taker after thirty turns.
		if played then
			if tick==0x2eef+60 then assert(m.score.zoom==-1 and m.scroll_y==24)
			elseif tick==0x2eef+67 then assert(m.score.last_zoom==238 and m.score.zoom==230)
			elseif tick==0x2f68 then assert(p.shooter_pose==0x155d and m.scroll_y==224)
			elseif tick==0x2f78 then assert(p.shooter_pose==0x155f)
			elseif tick==0x2eef+241 then assert(m.score.zoom==-1 and m.scroll_y==223)
			elseif tick==0x312a then assert(p.shooter_pose==0x1560 and m.scroll_y==48)
			end
		else
			if tick==0x3021 then assert(m.scroll_x==-16 and m.scroll_y==48)
			elseif tick==0x3022 then assert(m.scroll_x==-14 and m.scroll_y==52)
			elseif tick==0x3041 then assert(p.shooter_pose==0x1560 and m.scroll_y==176)
			elseif tick==0x3051 then assert(p.shooter_pose==0x1562 and m.scroll_y==224)
			elseif tick==0x3004+165 then assert(m.scroll_y==179)
			-- 1904a: after the net hold the view crosses back to the
			-- keeper, even when the dive went to the opposite post.
			elseif tick==0x31ed+55 then assert(m.scroll_x==(wrong_way and -32 or 32) and m.scroll_y==48)
			elseif tick==0x36a1+55 then assert(m.scroll_x==(wrong_way and 96 or 32) and m.scroll_y==48)
			end
		end
		-- World survey, frames 13018/13019 and 14223. The net holds
		-- the ball for sixty turns; the next step retains its vertical arc.
		if not played then
			local b<const> = m.ball
			if tick==12780 then
				assert(b.heading==204 and b.speed==104 and m.scroll_y==24)
				assert(b.x//65536==1568 and b.y//65536==740 and b.z//65536==218)
			elseif tick==12781 then
				assert(b.x//65536==1576 and b.y//65536==765 and b.z//65536==191)
				assert(b.heading==52 and b.speed==26 and m.scroll_y==28)
			elseif tick==13985 then
				assert(b.x//65536==-553 and b.y//65536==765 and b.z//65536==911)
				assert(b.heading==76 and b.speed==26)
			end
		end
		if p.kicks>before then assert((p.first_goals<<8|p.second_goals)==expected[p.kicks],'kick '..p.kicks..' '..p.first_goals..':'..p.second_goals) end
		if m.result.director.current_id==wanted then
			assert(tick==(played and 0x3b95 or 0x3c4a))
			assert(p.kicks==#expected and m.score.goals[0]==1 and m.score.goals[1]==1 and m.credits==0)
			if not played then
				assert(m.result.age==0 and m.result.portrait<0)
				for i=1,32 do match.advance(m,0) end
				assert(m.result.age==32 and m.result.portrait==0 and m.result.watch_on)
			end
			return
		end
	end
	error('shootout never returned')
end
-- The paid series cuts directly to the first pair. A foul in the box
-- keeps the field transition, but must not consume any meter samples.
local first_pair<const> = function(side, transition, direction)
	local field<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	local music_at, voice_at, turn
	field:on({event='penalty_music',handler=function() music_at=turn end})
	field:on({event='penalty_voice',handler=function() voice_at=turn end})
	penalties.begin(field,side)
	local kick<const> = field.shootout
	for tick=1,transition+233 do
		turn=tick
		penalties.advance(field)
		local age<const> = tick-transition
		if age==0 then assert(field.whiteout==8)
		elseif age==4 then assert(field.whiteout==6)
		elseif age>=21 then assert(field.whiteout==0) end
		if age>=31 and age<152 then
			assert(kick.penalty_slide==direction*slide(age-31))
		else assert(not kick.penalty_slide) end
		if side or age<77 then
			assert(not kick.board_scale_x and not kick.board_scale_y)
		elseif age==77 then
			assert(kick.board_scale_x==17 and kick.board_scale_y==1)
		elseif age==91 then
			assert(kick.board_scale_x==241 and kick.board_scale_y==1)
		elseif age==92 then
			assert(kick.board_scale_x==256 and kick.board_scale_y==17)
		elseif age==106 then
			assert(kick.board_scale_x==256 and kick.board_scale_y==241)
		elseif age>=107 then
			assert(kick.board_scale_x==256 and kick.board_scale_y==256)
		end
		if age>=2 and age<78 then
			assert(field.tracking.angle==2*(age-1) and field.tracking.focal==128+4*(age-1))
		elseif age>=78 and age<=173 then
			assert(field.scroll_y==math.abs(125-age))
		end
		if age<173 then assert(kick.power==0)
		elseif age==173 then assert(kick.power==2) end
		assert((not not kick.show_prompts)==(age>=188 and age<233))
	end
	assert(music_at==transition+1 and voice_at==transition+69)
end

return {kind='unit',tests={
	paid_opening=function() first_pair(nil,2,1) end,
	regulation_opening=function() first_pair(0,47,1) end,
	opposing_opening=function() first_pair(1,47,-1) end,
	cpu_wins_after_six=function() route(false) end,
	wrong_way_dives=function() route(false,true) end,
	shoot_and_save_to_qualify=function() route(true) end,
	away_win_keeps_both_captains_on_the_result_card=function()
		local season<const> = cup.new(0x13,0,0)
		local home<const>,away<const> = season.pads[0],season.pads[1]
		away.side,away.member=1,7
		local field<const> = field_entry(season,0x0b,1,3,0)
		finish.begin(field)
		field.state_machines:transition_to('full_time:/penalties')
		local kicks<const> = field.shootout
		while field.result.director.current_id=='penalties' do
			-- P1 lets the meter expire. P2 holds left through contact.
			local buttons = 0
			if kicks.taker==away then
				buttons=0x0400
				if not kicks.locked and kicks.power==106 then buttons=0x1400 end
			end
			match.advance(field,buttons)
		end
		assert(kicks.kicks==6 and kicks.second_goals==3 and kicks.first_goals==0)
		assert(field.result.director.current_id=='qualified' and not home.actor and away.actor)
		for i=1,75 do match.advance(field,0) end
		assert(not aem.current('music',assets.audio_round_clear))
		match.advance(field,0)
		assert(aem.current('music',assets.audio_round_clear))
		-- Each row opens on drawing 1, ten ticks apart. Check the image
		-- consumed by the renderer, not only the numeric pose.
		for i=77,83 do match.advance(field,0) end
		assert(captains[home.portrait]==assets.image_captain_0_loss_1_addr)
		for i=1,10 do match.advance(field,0) end
		assert(captains[away.portrait]==assets.image_captain_7_win_1_addr)
	end,
	two_humans_draw_then_only_right_pays=function()
		local c<const> = cup.new(0x13,0,0)
		c.pads[1].side=1;c.pads[1].member=7
		local m<const> = field_entry(c,0x0b,1,3,0)
		finish.begin(m)
		m.state_machines:transition_to('full_time:/penalties')
		local p<const> = m.shootout
		local last,last_kick=0,0
		while m.result.director.current_id=='penalties' do
			match.advance(m,0)
			if p.kicks~=last then
				last=p.kicks;last_kick=m.tick
				assert(p.kicks<=10 and p.first_goals==0 and p.second_goals==0 and p.marks[p.kicks-1]==1)
			end
		end
		assert(last==10 and m.tick-last_kick==61 and m.result.director.current_id=='offer')
		assert(m.teams[0].count==0 and m.teams[1].count==0 and not c.pads[0].actor and not c.pads[1].actor)
		local session<const> = cabinet.playing(m)
		for t=1,250 do
			cabinet.step(session,t==40 and 0x4000 or (t==50 and 0x8000 or 0))
			assert(m.result.choice==nil and m.result.director.current_id~='penalties')
			if session.current ~= m then
				local next<const> = session.current
				assert(next.credits==0 and next.score.minutes==1 and next.score.seconds==30)
				assert(not c.pads[0].actor and c.pads[1].side==1 and c.pads[1].captain and next.cup.country==0x0b)
				return
			end
		end
		error('right port did not return to a new regulation match')
	end,
	human_against_cpu_gets_an_extra_pair=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		penalties.begin(m)
		-- Play a real miss, then enter 2cba0 with a tied tenth attempt.
		local p<const> = m.shootout
		for tick=1,800 do
			penalties.advance(m)
			if p.resolved~=0 then break end
		end
		assert(p.resolved==2)
		for tick=1,120 do penalties.advance(m) end
		assert(p.kicks==0)
		p.kicks=9;p.first_goals=2;p.second_goals=2
		penalties.advance(m)
		assert(p.kicks==10 and p.first_goals==0 and p.second_goals==0 and not p.finished)
		for tick=1,46 do
			penalties.advance(m)
			assert(p.resolved==2)
		end
		penalties.advance(m)
		assert(p.resolved==0 and p.power==0 and m.scroll_y==0)
		assert(p.taker==m.cup.pads[0] and not p.goalkeeper.penalty.controller and not p.locked)
	end,
	original_decisions_for_either_starting_side=function()
		for first=0,1 do
			local board<const> = {marks={},versus=true,first_side=first}
			for kicks=6,10 do
				for lead=-3,3 do
					board.kicks=kicks-1
					board.first_goals,board.second_goals=math.max(lead,0),math.max(-lead,0)
					board.winning_side=nil
					local expected<const> = decisions[(kicks-6)*7+lead+3]
					assert(series.complete(board)==(expected~=0))
					if expected==2 then assert(board.winning_side==first)
					elseif expected==1 then assert(board.winning_side==1-first)
					else assert(not board.winning_side) end
				end
			end
		end
	end,
	sudden_death_requires_both_attempts=function()
		local board<const> = {marks={},first_side=0,kicks=10,first_goals=0,second_goals=0}
		series.record(board,true)
		assert(not series.complete(board))
		series.record(board,true)
		assert(not series.complete(board) and not board.marks[0] and not board.marks[1])
		series.record(board,false)
		assert(not series.complete(board))
		series.record(board,true)
		assert(series.complete(board) and board.winning_side==1 and board.marks[0]==1 and board.marks[1]==0)
	end,
}}
