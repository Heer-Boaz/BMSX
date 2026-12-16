require('tests/football_world')
local cabinet<const> = require('tests/cabinet_start')
local assign<const> = require('game/controls').assign
local field_entry<const> = require('tests/field_entry').players
local cup<const> = require('game/cup')
local match<const> = require('game/match')
local score<const> = require('game/score')
local kick<const> = require('game/kick')

-- State at the end of the last running tick. No future timer, decision,
-- target scene, pose or rendered frame is passed to the guest.
local ended<const> = function(us,fr,round)
	local m<const> = field_entry(cup.new(0x13,0,0),6,round or 1,3,0)
	m.tick=0x28eb-m.field_clock;m.rng=0x0d4a;m.flow:transition_to('/open_play')
	m.score.minutes=0;m.score.seconds=0;m.score.goals[0]=us;m.score.goals[1]=fr
	m.owner=m.players[16];m.ball.x=1495<<16;m.ball.y=3641<<16;m.ball.flags=0xc001
	m.scroll_x=91;m.scroll_y=147
	match.advance(m,0)
	assert(m.result and m.score.goals[0]==us and m.score.goals[1]==fr)
	return m
end

local watch_route<const> = function(skip)
	local m<const> = ended(0,1)
	local f<const> = m.result
	local h,n=0x811c9dc5,0
	local last<const> = skip and 0x2a33 or 0x2e3f
	for t=0x28ec,last+127+343 do
		local keys=0
		if skip and t>=0x29ef and t<=0x2a53 and ((t-0x29ef)&3)<2 then keys=skip end
		match.advance(m,keys)
		if t==0x28f3 then assert(m.score.caption==6 and m.score.slide==320) end
		if t==0x296e then assert(f.director.current_id=='offer' and not f.watch_on and f.age==0) end
		if t==0x298d then assert(f.age==31 and f.portrait<0) end
		if t==0x298e then assert(f.age==32 and f.portrait==0 and f.watch_on) end
		if t==0x2997 then assert(f.age==41 and f.portrait==0) end
		if t>=0x2990 and t<=last then
			h=(h~t)*16777619;h=(h~(f.watch//100))*16777619;n=n+1
		end
		if t==last then assert(f.director.current_id=='refused' and f.portrait==2 and f.watch==0) end
		if t==last+5 then assert(f.portrait==3) end
		if t==last+10 then assert(f.portrait==4) end
		if t==last+15 then assert(f.portrait==5) end
		if t==last+109 then assert(f.director.current_id=='game_over') end
		if t==last+169 then assert(m.score.caption==7 and m.score.slide==0) end
		if t==last+127+342 then assert(f.director.current_id=='game_over') end
	end
	assert(n==(skip and 164 or 1200))
	assert(h==(skip and 0x29a04c35 or 0x1be6273b),'published watch: '..h)
	assert(m.score.goals[1]==1 and m.ball.x==1495<<16 and m.ball.y==3641<<16 and m.owner==m.players[16])
	assert(m.scroll_x==91 and m.scroll_y==147 and m.rng==0xd4a and f.director.current_id=='attract')
	assert(not match.advance(m,0),'no redraw of a finished stadium')
end

local paid<const> = function(draw)
	local m=ended(draw and 1 or 0,1)
	local session<const> = cabinet.playing(m)
	local last<const> = draw and 0x2bb5 or 0x2b42
	local h=0x811c9dc5
	for t=0x28ec,last+312 do
		local keys=0
		if t>=0x2a3f and t<0x2a44 then keys=64
		elseif t>=0x2a7b and t<0x2a85 then keys=128
		elseif draw and t>=0x2acb and t<0x2ad0 then keys=2
		elseif draw and t>=0x2adf and t<0x2ae4 then keys=16 end
		cabinet.step(session,keys)
		if t>=0x2990 and t<=0x2a7b then h=(h~t)*16777619;h=(h~(m.result.watch//100))*16777619 end
		if t==0x2a44 then assert(m.credits==1 and not m.result.sign,'coin latch') end
		if t==0x2a7c then
			assert(m.result.director.current_id==(draw and 'offer' or 'accepted') and m.credits==0)
			assert(m.result.watch_on==not draw and m.score.fraction==255)
		end
		if draw and t==0x2acb then assert(m.result.choice==1,'NORMAL GAME') end
		if t==(draw and 0x2b67 or 0x2af4) then assert(m.result.portrait==6) end
		if t==(draw and 0x2b7b or 0x2b08) then assert(m.result.portrait==7) end
		if session.current ~= m then
			local next<const> = session.current
			assert(t==last and next~=m and next.field_clock==last+70 and next.tick==-69)
			assert(m.score.goals[1]==1 and next.score.goals[1]==0 and next.credits==0 and next.rng==m.rng)
			m=next
		end
		if t==last+311 then assert(m.score.fraction==54) end
	end
	assert(h==0x8507a9d2)
	assert(m.ball.flags&0x8000~=0 and m.score.minutes==1 and m.score.seconds==30 and m.score.fraction==53)
end

return {kind='unit',tests={
	watch_runs_out=function() watch_route(false) end,
	separate_button_edges_advance_watch=function() watch_route(16) end,
	third_button_advances_watch=function() watch_route(1<<16) end,
	referee_loop_continues_through_paid_choice = function()
		local game<const> = ended(1, 1)
		for tick = 1, 131 + 32 do match.advance(game, 0) end
		local offer<const> = game.result
		assert(offer.watch_on and offer.portrait == 0)
		for tick = 1, 169 do
			match.advance(game, tick == 150 and 64 or tick == 155 and 128 or 0)
		end
		assert(offer.choice == 0 and not offer.watch_on and offer.portrait == 0)
		match.advance(game, 0)
		assert(offer.portrait == 1)
		for tick = 171, 220 do match.advance(game, 0) end
		assert(offer.portrait == 0 and offer.choice == 0)
	end,
	paid_continue_plays_next_match=function() paid(false) end,
	menu_ignores_early_confirm_and_folds_only_the_other_row = function()
		local game<const> = ended(1, 1)
		local menu<const> = game.result
		for i = 1, 131 + 32 + 2 do match.advance(game, 0) end
		match.advance(game, 64)
		match.advance(game, 128)
		match.advance(game, 0)
		assert(menu.choice == 0 and menu.open_scale == 16)
		for i = 1, 15 do
			match.advance(game, i == 1 and 16 or 0)
			assert(menu.open_scale == (i + 1) * 16)
		end
		match.advance(game, 2)
		assert(menu.choice == 0 and not menu.open_scale and menu.other_scale == 256)
		match.advance(game, 0)
		match.advance(game, 2)
		assert(menu.choice == 1)
		match.advance(game, 1<<16)
		for i = 0, 15 do
			assert(menu.choice == 1 and menu.other_scale == 241 - i * 16)
			match.advance(game, i == 0 and 1 or 0)
		end
		assert(menu.director.current_id == 'accepted' and menu.other_scale == 0)
	end,
	paid_draw_offers_normal_game=function() paid(true) end,
	final_round_draw_retries_without_pk=function()
		local m<const> = ended(1,1,7) -- e786: even a paid draw in the final skips e860
		local session<const> = cabinet.playing(m)
		for t=0x28ec,0x2b70 do
			cabinet.step(session,t==0x2a3f and 64 or (t==0x2a7b and 128 or 0))
			assert(m.result.choice==nil and m.result.director.current_id~='penalties')
			if session.current ~= m then
				local next<const> = session.current
				assert(next.round==7 and next.difficulty==15 and next.score.goals[0]==0 and next.score.goals[1]==0 and next.credits==0)
				return
			end
		end
		error('final did not retry on the next credit')
	end,
	paid_draw_default_is_the_pk_controller=function()
		local m<const> = ended(1,1)
		local session<const> = cabinet.playing(m)
		for t=0x28ec,0x2a7c+616+16+198 do
			local keys=t==0x2a3f and 64 or (t==0x2a7b and 128 or 0)
			cabinet.step(session,keys);assert(session.current==m)
			if t==0x2da7 or t==0x2db0 then assert(m.whiteout==8)
			elseif t==0x2da8 then assert(m.whiteout==0)
			elseif t==0x2daf then assert(m.whiteout==7) end
		end
		assert(m.result.director.current_id=='penalties' and m.result.choice==0)
	end,
	win_runs_original_player_and_panel_programs=function()
		local m<const> = ended(1,0)
		local fg,panel=0x811c9dc5,0x811c9dc5
		for t=0x28ec,0x2acb do
			match.advance(m,0)
			local f<const> = m.result
			if t==0x296e then assert(f.director.current_id=='qualified') end
			if t>=0x29c2 and t<=0x29e0 then fg=(fg~t)*16777619;fg=(fg~f.player_x)*16777619 end
			if t>=0x29c1 and t<=0x29df then
				panel=(panel~t)*16777619;panel=(panel~(f.panels[1].x&65535))*16777619;panel=(panel~f.panels[1].speed)*16777619
			end
			if t==0x29c1 then assert(m.cup.pads[0].portrait==0x40) end
			if t==0x29c3 then assert(m.cup.pads[0].portrait==0x48) end
		end
		assert(fg==0xbfeb5d5c and panel==0xb10a52ef,'MC68020 player/panel positions')
		assert(m.result.director.current_id=='opponent_select' and m.score.goals[0]==1 and match.advance(m,0))
	end,
	credits_are_edges_and_cabinet_limit_is_nine=function()
		local m<const> = ended(0,1)
		for i=1,16 do match.advance(m,64);match.advance(m,64);match.advance(m,0) end
		assert(m.credits==9 and m.score.goals[1]==1)
	end,
	player_credit_survives_a_change_of_control=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local a<const> = m.players[1]
		m.owner=a;m.ball.x=-0x1a10<<16;m.ball.flags=0x8000
		kick.launch(m,a,128,63,0x220000)
		assign(m.cup.pads[0],m.players[3])
		score.award(m,0x1600)
		assert(m.cup.pads[0].goals==1 and m.cup.pads[0].total==1 and a.goals==1)
		kick.launch(m,a,128,63,0x220000);score.award(m,0x1700)
		assert(m.score.goals[0]==2 and m.cup.pads[0].goals==1 and a.goals==2)
	end,
}}
