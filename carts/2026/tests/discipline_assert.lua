local available<const> = require('game/relations').available
local pitch<const> = require('rules/pitch')
local aem<const> = require('cartlib/aem')
local assets<const> = require('bmsx/assets')
require('tests/football_world')
local field_entry<const> = require('tests/field_entry').players
local clock<const> = require('cartlib/clock')
local match<const> = require('game/match')
local cup<const> = require('game/cup')

local camera<const> = require('video/camera')
local play<const> = require('tests/discipline_driver').play

-- Controlled box contact. Place the two players and the watching official;
-- take (or defend) the ensuing single kick with the cabinet switches.
local box<const> = function(side,score_goal,expired,red)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	if red and score_goal then m.rng=0x908e end
	for i=1,250 do match.advance(m,0) end
	local sign<const> = side==1 and 1 or -1
	local a<const>,v<const> = m.players[(1-side)*11+3],m.players[side*11+4]
	local x<const> = 0x1500*sign
	a.x,a.y,a.screen_x,a.screen_y=x,0xe00,0,96;v.x,v.y=x,0xe00
	m.referee.x,m.referee.y=(x-0x200)<<16,0xe00<<16;m.referee.busy=false;m.referee.facing=0
	if red then m.cup.pads[0].fouls=2 end
	m.referee:judge_contact(a,v);assert(m.set_piece.offender==a and m.set_piece.side==side)
	if expired then m.score.minutes,m.score.seconds=0,0 end
	local entered,verdict,returned=false,0,false
	local impact,field_return
	local call,whistle=false,false
	local clock<const> = m.score.fraction
	for i=1,2400 do
		local keys=0
		if m.shootout then
			local p<const> = m.shootout
			if not entered and not score_goal then
				m.credits=1
				keys=0x8000
			end
			entered=true
			assert(p.side==side and p.kicks==0 and m.credits==(score_goal and 0 or 1))
			-- The booking advances the CPU's shot choice. For a conceded
			-- penalty send the human keeper away from the flight of the ball.
			if side==0 then keys=keys|16
			elseif score_goal then keys=m.ball.vx>0 and 8 or 4
			else keys=m.ball.vx>0 and 4 or 8 end
			if p.resolved~=0 then verdict=p.resolved end
		end
		match.advance(m,keys)
		if m.shootout and m.shootout.resolved~=0 and not impact then impact=i end
		if entered and not m.shootout then
			if not field_return then
				field_return=i
				assert(m.tracking.angle==152 and m.tracking.focal==432,'penalty lens lost at field cut')
				m:on({event='kickoff_voice',handler=function() call=true end})
				m.referee:on({event='blow_whistle',handler=function() whistle=true end})
				assert(i-impact==(score_goal and 274 or 213))
			end
			local elapsed<const> = i-field_return
			if not m.set_piece then
				assert(elapsed==(score_goal and 186 or 0))
				returned=true
				break
			end
			assert(m.score.caption==(elapsed>=64 and 2 or 0))
		end
	end
	assert(returned and verdict~=0 and m.score.fraction==clock,'single penalty did not return to regulation')
	assert(m.score.goals[side]==(verdict==3 and 1 or 0) and m.score.goals[1-side]==0)
	if red then assert(m.teams[0].outfield_count==9) end
	if score_goal then assert(verdict==3 and m.ball.x >>> 16==0 and m.ball.y >>> 16==0xe80 and not m.ball.parked,'no goal and centre restart')
	else assert(verdict==2 and m.owner.has_ball and m.owner.is_goalkeeper and m.owner.side~=side,'no keeper restart after miss') end
	if score_goal then
		assert(call and whistle and m.whiteout==0,'restart is visible, announced and whistled')
		for side=0,1 do
			local keeper<const> = m.teams[side].goalkeeper
			assert(math.abs(keeper.x-(side==0 and 0x1800 or -0x1800))<=32
				and math.abs(keeper.y-0xe80)<=32,'keeper not back in kickoff formation')
		end
		for i=1,22 do
			local p<const> = m.players[i]
			if not p.sent_off and not p.is_goalkeeper then
				local dx<const>,dy<const> = -p.x,0xe80-p.y
				local x<const>,y<const> = require('game/geometry').vector(p.facing,1)
				assert(dx*x+dy*y>0,'field player not facing centre: '..i)
			end
		end
	elseif expired then
		for turn=1,42 do match.advance(m,0) end
		assert(not m.result,'final whistle before the keeper turns')
	elseif side==1 then
		-- B during the reveal: the keeper can already throw by hand.
		for turn=1,55 do match.advance(m,turn==32 and 32 or 0) end
		assert(m.ball.speed>0 and m.ball.vx<0,'early throw ignored during field return')
	else
		local captain<const> = m.players[1]
		assert(m.scroll_x==0 and captain.x==captain.home_x,'field restored at midfield')
		match.advance(m,0x8000)
		assert(m.credits==0)
		for turn=2,30 do match.advance(m,0) end
		assert(m.tracking.focal==432,'zoomed out before keeper delivery')
		for turn=31,42 do match.advance(m,0) end
		assert(m.tracking.focal==344,'normal view not restored')
		assert(m.scroll_x < -300 and captain.x < -1000,'camera and team follow the keeper during the reveal')
		for turn=43,60 do match.advance(m,0) end
		assert(m.whiteout==0 and m.owner.has_ball)
		local service_x<const> = m.scroll_x
		for turn=1,300 do
			match.advance(m,0)
			if not m.ball.parked and m.ball.speed>0 then break end
		end
		assert(m.ball.speed>0,'keeper did not distribute the ball')
		for turn=1,40 do match.advance(m,0) end
		assert(m.scroll_x>service_x+40,'camera left behind after distribution')
	end
	if expired then
		match.advance(m,0)
		assert(m.result and m.whiteout==0,'final whistle and unobscured field')
	end
	m.scene:dispose()
end

-- Start at 245f4 with the two actual offender records observed on World.
-- The input RNG selects the observed trip/no-trip branch; all motion,
-- pose holds, friction and the controller signal are calculated in BLua32.
local walk_exit<const> = function(x,y,seed,steps,ticks,final_x,hold)
	local g<const> = {raised=true,release_actor=true,red=true}
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	local a<const> = m.players[3]
	m.rng,m.referee.y=seed,0x1900<<16
	a.x,a.y,a.facing=x,y,64
	m.set_piece = g
	a.state_machines:dispatch('receive_card')
	for i=1,ticks do
		a.restart_director:update()
		if i==steps then assert(a.x==-0xb00 and a.y==0x18ff)
		elseif i==steps+13 then assert(a.x==-0xb00 and a.y==0x1a7f)
		elseif i==steps+25 then assert(a.x==-0xa01 and a.y==0x1b60)
		elseif i==steps+117 then assert(a.x==15 and a.y==0x1b60) end
	end
	assert(not g.exited and a.x==final_x and a.y==0x1b60)
	a.restart_director:update()
	assert(g.exited and g.exit_wait==hold)
	m.scene:dispose()
end

local wall_at_end_line<const> = function(side,expected,late)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	for i=1,250 do match.advance(m,0) end
	local offender<const>,victim<const> = m.players[(1-side)*11+3],m.players[side*11+4]
	local x<const> = side==0 and -0x1900 or 0x1900
	offender.x,offender.y,victim.x,victim.y=x,0x400,x,0x400
	offender.screen_x,offender.screen_y=0,96
	m.referee.x,m.referee.y=(x-0x200)<<16,0x400<<16
	m.referee.busy,m.referee.facing=false,0
	m.referee:judge_contact(offender,victim)
	assert(m.set_piece)
	if late then
		-- Only the offender is close enough to arrive before the kick.
		for i=12,21 do
			local defender<const> = m.players[i]
			defender.walk=4
			if defender~=offender then defender.x=0x1400 end
		end
	end
	local peak=0
	for tick=1,1500 do
		match.advance(m,0)
		if not m.set_piece then break end
		local count=0
		for i=1,10 do
			if m.players[(1-side)*11+i]:has_tag('in_wall') then count=count+1 end
		end
		peak=math.max(peak,count)
	end
	assert(not m.set_piece and peak==expected,'defenders in the wall: '..peak)
	for i=1,2 do match.advance(m,0) end
	for i=1,10 do
		local d<const> = m.players[(1-side)*11+i]
		assert(available(d),'defender unavailable after free kick: '..i)
	end
	m.scene:dispose()
end

local flank_keys<const> = require('tests/discipline_driver').flank_keys

-- World: enable orders after the foul so the opening remains identical.
local free_kick_menu<const> = function(close)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	m.rng=0x908e
	local release<const> = math.max(3484,close)
	for tick=0x94e,release do
		local keys=flank_keys(tick)
		if tick==3300 then m.cup.special_menu=true end
		if tick==3322 or tick==close then keys=keys|(1<<16) end
		match.advance(m,keys)
		if tick>=3322 and tick<close then
			assert(m.stations[0]:has_tag('choosing_order'),'board available while aiming the free kick')
		end
		if tick>=3322 and tick<release then assert(m.set_piece and m.ball.speed==0,'premature free kick') end
	end
	assert(not m.set_piece and m.ball.speed==44 and m.ball.heading==128,'free kick due on '..release)
	m.scene:dispose()
end

-- World, USA–France: same flank foul, third offence for red. Run the
-- entire pursuit from the field-entry seed.
local card_invasion<const> = function(red)
	local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
	m.rng=0x908e
	if red then m.teams[1].fouls=2 end
	m.cup.invader_rate,m.cup.invader_points=1,120
	local reaction<const> = red and 0x1047 or 0xe27
	local surprise
	m:on({event='invader_surprise',handler=function() surprise=m.tick+0x94e end})
	for tick=0x94e,(red and 0x141f or 0x120c) do
		m:advance(flank_keys(tick))
		if tick==reaction then
			assert(surprise==tick and m.score.caption==0,'unobstructed reaction after the card')
			assert(m.referee.x >>> 16==(red and 250 or -95) and m.referee.y >>> 16==(red and 1520 or 1295))
			assert(m.set_piece.side==0 and m.teams[1].outfield_count==(red and 9 or 10))
		elseif tick==(red and 0x141e or 0x120b) then
			assert(m.ball.speed==0 and not m:has_tag('live_play'),'premature free kick')
		end
	end
	assert(m:has_tag('live_play') and m.ball.speed==44,'USA free kick after the invasion')
	m.scene:dispose()
end

return {kind='unit',phase_cycles={flank_save=380000000,flank_penalty=380000000,flank_comeback=1900000000,yellow_invasion=600000000,red_invasion=600000000,red_regroup=300000000,late_wall=240000000,left_wall=240000000,right_wall=240000000,early_choice=240000000,late_choice=240000000,flank_free_kick=240000000,follow_play=190000000,field_discipline=2032128000,penalty_scored=190000000,red_penalty_miss=190000000,red_penalty=190000000,penalty_after_expiry=190000000,penalty_missed=190000000,save_and_throw=190000000,miss_after_expiry=190000000},tests={
	-- Play through the wing foul and the 1–0, then leave P1's stick
	-- neutral. After France's second goal the marker passes through
	-- two returning defenders before reaching the kickoff taker.
	flank_comeback=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		local pad<const> = m.cup.pads[0]
		for tick=0x94e,0x2f80 do
			m:advance(flank_keys(tick))
			if tick==0x11e8 then
				assert(m.score.goals[0]==1 and m.score.goals[1]==0)
			elseif tick==0x1b41 then
				assert(pad.actor==m.players[11] and pad.actor.has_ball,'keep control of the keeper while the outfield regroups')
			elseif tick==0x2c4d then
				assert(m.score.goals[0]==1 and m.score.goals[1]==2 and pad.actor==m.players[8])
			elseif tick==0x2c57 then
				assert(pad.actor==m.players[9])
			elseif tick==0x2c67 then
				assert(pad.actor==m.players[1])
			elseif tick==0x2dd5 then
				assert(m:has_tag('live_play') and m.owner==pad.actor and m.ball.speed==26)
			end
		end
		assert(m.owner==m.players[9] and m.owner.has_ball,'USA recovered the ball on the right')
		for tick=0x2f81,0x3188 do m:advance(0) end
		-- The French runner finishes waiting for a pass after the US
		-- regain possession. His first stride clears the carrier diagonally.
		local runner<const> = m.players[12]
		local x<const>,y<const> = runner.x,runner.y
		m:advance(0)
		assert(m.owner==m.players[9] and m.owner.has_ball)
		assert(runner.y<y and runner.x-x>y-runner.y,'runner should move mostly upfield, not toward the sideline')
		for tick=0x318a,0x3190 do m:advance(0) end
		assert(m.result and m.score.goals[0]==1 and m.score.goals[1]==2)
		m.scene:dispose()
	end,
	yellow_invasion=function() card_invasion(false) end,
	red_invasion=function() card_invasion(true) end,
	late_wall=function() wall_at_end_line(0,1,true) end,
	left_wall=function() wall_at_end_line(0,3) end,
	right_wall=function() wall_at_end_line(1,2) end,
	referee_footing=function()
		local game<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local official<const> = game.referee
		-- World 209CC at A67: starting at X=0, compare the field position
		-- immediately before and after planting the foot in both directions.
		local check<const> = function(facing,heading,turn,before,after)
			official.x,official.facing=0,facing
			game.ball.speed,game.ball.heading=24,heading
			official.state_machines:dispatch('ball_contact')
			for tick=0xa67,turn-1 do official.state_machines:update_clock(clock.gameplay) end
			assert(official.x >>> 16==before,'before step: '..(official.x >>> 16))
			official.state_machines:update_clock(clock.gameplay)
			assert(official.x >>> 16==after,'after step: '..(official.x >>> 16))
		end
		check(0,128,0xb08,-295,-415)
		check(128,0,0xb04,304,431)
		check(0,0,0xab5,265,416)
		check(128,128,0xab9,-256,-400)
	end,
	nearby_offender=function()
		local game<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local official<const>,offender<const> = game.referee,game.players[3]
		-- Exactly one body length away, so no running turn separates
		-- the last whistle pose and the first visible card.
		game.flow:transition_to('/open_play')
		official.facing,official.busy=64,false
		offender.x,offender.y,offender.screen_x,offender.screen_y=0,0x1100,0,100
		official:judge_contact(offender,game.players[21])
		local restart<const> = game.set_piece
		local blows=0
		official:on({event='blow_whistle',handler=function() blows=blows+1 end})
		official.state_machines:dispatch('card_decided')
		local issue<const> = game.score.info.issue
		for turn=0,30 do
			official.state_machines:update_clock(clock.gameplay)
			assert(blows==(turn<11 and 0 or 1))
			assert(not restart.raised and game.score.info.issue==issue)
		end
		official.state_machines:update_clock(clock.gameplay)
		assert(restart.raised and game.score.info.issue==issue+1)
		assert(official.x==0 and official.y==0x1000<<16)
		for turn=1,88 do official.state_machines:update_clock(clock.gameplay) end
		assert(blows==1 and game.score.info.issue==issue+1)
	end,
	card_reactions=function()
		local game<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local player<const> = game.players[3]
		local restart<const> = {raised=false,red=false}
		player.facing,player.y=64,0x800
		game.set_piece = restart
		player.state_machines:dispatch('receive_card')
		player.restart_director:update()
		restart.raised=true
		-- Yellow opens once, then alternates the last two poses.
		for _,graphic in ipairs({0x4d1,0x4d2,0x4d3,0x4d2,0x4d3}) do
			for turn=1,9 do
				player.restart_director:update()
				assert(player.graphic==graphic and player.layer2==0 and player.layer3==0)
			end
		end
		restart.release_actor=true
		player.restart_director:update()
		-- Red viewed from the opposite side holds the last pose.
		player.facing,player.y=192,0x1800
		restart.red,restart.release_actor=true,false
		player.state_machines:dispatch('receive_card')
		for turn=0,79 do
			player.restart_director:update()
			assert(player.graphic==0x4db+math.min(3,turn >>> 3))
		end
	end,
	dismissal_interrupts_protest = function()
		local game<const> = field_entry(cup.new(0x13, 0, 0), 6, 1, 3, 0)
		local player<const>, referee<const> = game.players[3], game.referee
		game.set_piece = { protesters = 1 }
		referee.x, referee.y, referee.facing = 0, 0x1000 << 16, 0
		player.x, player.y = 256, 0x1000 + 112
		player.state_machines:dispatch('join_protest', 0)
		assert(player.assignment == game.set_piece and game.set_piece.protesters == 1)
		player.restart_director:update()
		player.restart_director:update()
		assert(game.set_piece.protesters == 0)
		player.state_machines:dispatch('sent_off')
		assert(player.sent_off and not player.assignment)
	end,
	short_exit=function()
		walk_exit(-0xaf3,0x11be,0x2000,0x17c8-0x1786,0x18fe-0x1786,0xd15,60)
	end,
	long_exit=function()
		walk_exit(0x3bb,0xd4e,0,0x2440-0x2396,0x252c-0x2396,0xd13,180)
	end,
	-- Let the official follow the opening attack. Stage a challenge
	-- on the near flank, without positioning or aiming the referee.
	follow_play=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		for tick=0x94e,2840 do
			match.advance(m,tick>=0xa65 and tick<0xaa1 and 8 or 0)
		end
		local offender<const>,victim<const> = m.players[7],m.players[17]
		offender.x,offender.y=1100,4700
		victim.x,victim.y=1110,4700
		camera.publish_actor(m,offender)
		m.referee:judge_contact(offender,victim)
		assert(m.set_piece and m.set_piece.offender==offender and m.set_piece.side==1)
	end,
	-- World flank-shot: play from the first paid field turn, without
	-- staging the foul, selecting the taker or moving the keeper.
	early_choice=function() free_kick_menu(3352) end,
	late_choice=function() free_kick_menu(3502) end,
	-- Same flank contact, third French foul. The two protesters finish
	-- their gestures separately and both move away before the free kick.
	red_regroup=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		m.teams[1].fouls=2
		local first<const>,second<const> = m.players[16],m.players[17]
		local x,y
		for tick=0x94e,3608 do
			match.advance(m,flank_keys(tick))
			if tick==3399 then
				x,y=second.x,first.y
			elseif tick==3436 then
				assert(first.y<y and second.x==x,'the first protester should leave alone')
			elseif tick==3489 then
				assert(second.x>x,'the second protester did not leave')
			elseif tick==3578 then
				assert(m.players[12].y>pitch.playing_width+pitch.touchline,'sent-off player returned to the pitch')
			elseif tick==3590 then
				assert(m.players[12].facing==96,'replacement did not turn towards the ball')
			end
		end
		assert(m.teams[1].outfield_count==9)
		assert(first.y<y-0x400 and second.x>x+0x200,'protesters still around the referee')
	end,
	flank_free_kick=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		local defence_x,booking_pan,shot_x,shot_y
		for tick=0x94e,3617 do
			match.advance(m,flank_keys(tick))
			if tick==2792 then assert(m.players[1].facing==224,'fouled player did not turn towards the ball')
			elseif tick==2812 then defence_x=m.players[13].x
			elseif tick==2814 then
				assert(m.score.caption==11 and m.players[13].x>defence_x,'defence stood still during booking')
			elseif tick==2998 then assert(m.players[12].facing==72,'booked player did not start turning')
			elseif tick==3009 then
				booking_pan=m.scroll_x
				assert(m.players[12].facing==144,'booked player did not turn towards the ball')
			elseif tick==3040 then
				assert(m.scroll_x>booking_pan,'camera left the booked player before the taker reached the spot')
			elseif tick==3060 then
				assert(m.scroll_x<booking_pan,'camera did not follow the free kick')
			elseif tick==3121 then
				assert(m.ball.x >>> 16==-1266 and m.ball.y >>> 16==3292 and m.ball.speed==0)
			elseif tick==3484 then
				assert(not m.set_piece and m.ball.speed==44 and m.ball.heading==128)
			elseif tick==3504 then assert(m.cup.pads[0].actor==m.players[9])
			elseif tick==3505 then assert(m.cup.pads[0].actor==m.players[7])
			elseif tick==3545 then assert(m.players[1].x< -1139,'free kick taker did not rejoin the attack')
			elseif tick==3585 then shot_x,shot_y=m.players[2].x,m.players[2].y
			elseif tick==3609 then
				assert(m.players[2].x<shot_x-500 and m.players[2].y>shot_y+200,'shooter stopped at contact')
			elseif tick==3616 then assert(m.score.goals[0]==0) end
		end
		assert(m.score.goals[0]==1 and m.score.goals[1]==0 and not m.score.own_goal)
	end,
	field_discipline=function(t)
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local yellow,red,kicks,yellows,reds,announced=false,false,0,0,0,0
		local before,pending,prev,decision=0,0,0,0
		local info<const> = m.score.info
		local shown,cleared,issue=0,0,0
		local taker,lane_x,lane_y
		local voices<const> = {
			assets.audio_cue_03, assets.audio_cue_05, assets.audio_cue_04,
			assets.audio_cue_03, assets.audio_cue_05, assets.audio_cue_04,
			assets.audio_cue_03, assets.audio_cue_06, assets.audio_cue_4d, assets.audio_cue_04,
		}
		-- The approach to the third foul determines the walk to the tunnel.
		local departure, left_pitch, in_box = false, false, false
		local return_tick
		local spoken,sign_started=0,0
		local whistles,kickoff=0,false
		-- Follow P1's card sequence, not fouls committed by the opposition.
		local controller<const> = m.cup.pads[0]
		local g
		m.referee:on({event='blow_whistle',handler=function()
			if not kickoff then assert(m.tick==208);kickoff=true
			elseif m.set_piece and m.set_piece.officiated==controller then
				whistles=whistles+1
				assert(m.tick==decision+11 and not m.set_piece.raised)
			end
		end})
		for i=1,14000 do
			local prior<const> = g
			match.advance(m,m.tick<242 and 0 or play(m))
			g=m.set_piece
			if g and g.officiated~=controller then g=nil end
			if return_tick then
				local turn<const> = m.tick-return_tick
				local lens<const> = m.tracking
				assert(lens.projected_angle==64+turn*2 and lens.projected_height==152-turn)
				if turn==32 then
					assert(lens.projected_focal==344)
					return_tick=nil
				end
			end
			if sign_started~=0 and m.tick-sign_started==40 then
				spoken=spoken+1
				assert(aem.current('sfx',voices[spoken]),'missing call '..spoken)
			end
			local c<const> = m.score.caption
			if c~=prev and c>=10 and g then
				if c==11 or c==12 then
					local lens<const> = m.tracking
					assert(lens.projected_angle==192 and lens.projected_height==120 and lens.projected_focal==600)
				end
				sign_started=m.tick
				if c==10 then before=m.score.minutes*60+m.score.seconds;decision=m.tick;assert(info.name==nil)
				elseif c==11 then assert(m.tick-decision==126);yellow=true;yellows=yellows+1
				elseif c==12 then
					assert(m.tick-decision==124)
					red=true;reds=reds+1
					local foul<const> = m.set_piece
					assert(foul.side==1)
					in_box=foul.x>=pitch.penalty_front and foul.x<pitch.goal_line
						and foul.y>=pitch.penalty_near and foul.y<pitch.penalty_far
				elseif c==13 then
					assert(red and info.name and not left_pitch, 'departure after red card')
					departure=true
				elseif c==14 then
					assert(not in_box,'free kick inside the box')
					pending=m.ball.kicks;announced=announced+1
				end
				t:log('caption '..c..' controller fouls '..m.cup.pads[0].fouls..' tick '..m.tick)
			end

			-- The taker may keep the same AI lane after the restart. His
			-- temporary approach mark must not replace its destination.
			if g and g.taker and not taker then
				taker=g.taker
				lane_x,lane_y=taker.aim_x,taker.aim_y
			end
			if g and info.issue~=issue then
				shown=shown+1
				assert(g.raised and info.name and info.shirt==11-g.offender.role and info.fouls==g.offender.fouls and info.goals==g.offender.goals)
			elseif info.name==nil and cleared<shown then
				cleared=shown
				if g.red then
					assert(g.exited and g.leave_group)
					left_pitch=true
				else assert(m.tick-decision==249 and not g.release_actor,'yellow cleared at '..(m.tick-decision)) end
			end
			if prior and g==prior and c>=10 then assert(m.score.minutes*60+m.score.seconds==before) end
			if prior and not g and announced~=0 then
				local lens<const> = m.tracking
				assert(lens.projected_angle==64 and lens.projected_height==152 and lens.projected_focal==344)
				assert(m.ball.kicks>pending and (m.ball.speed==32 or m.ball.speed==44),'free kick not taken')
				assert(taker.aim_x==lane_x and taker.aim_y==lane_y,'free kick overwrote the open-play lane')
				taker=nil
				kicks=kicks+1;announced=0
				return_tick=m.tick
			end
			if red and (kicks==3 or m:has_tag('penalty_scene')) then
				if in_box then assert(kicks==2 and m.shootout.side==1)
				else assert(kicks==3) end
				assert(departure and left_pitch and m.teams[0].outfield_count==9)
				assert(yellow and yellows==2 and reds==1 and m.cup.pads[0].fouls==3)
				assert(shown==3 and cleared==shown and kickoff and whistles==3 and spoken==#voices-(in_box and 1 or 0))
				return
			end
			issue=info.issue
			prev=c
			if m.result then break end
		end
		error('no red-card restart; fouls '..m.cup.pads[0].fouls..' free kicks '..kicks..' at tick '..m.tick)
	end,
	-- World flank-shot: move the witnessed foul inside the box at 17D50.
	-- The CPU keeper stays central. Right + A must beat him, not be saved.
	flank_penalty=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		for tick=0x94e,3856 do
			if tick==3027 then m.set_piece.x,m.set_piece.y=-0x1500,0xe00 end
			m:advance(tick==3301 and 24 or flank_keys(tick))
			if tick==3444 then assert(m.score.goals[0]==1,'penalty not credited')
			elseif tick==3657 then
				assert(m.ball.x >>> 16==0 and m.scroll_x<0,'camera missed the return pan')
			elseif tick==3843 then
				assert(not m.set_piece and m.tracking.focal==432,'field lens changed before kickoff')
			elseif tick==3844 then
				assert(m.ball.x >>> 16==28 and m.ball.y >>> 16==3670,'first touch after penalty goal')
			end
		end
		assert(m.tracking.focal==344 and m.ball.x >>> 16~=0,'play did not resume')
		m.scene:dispose()
	end,
	-- Same foul, same power, straight down the middle. Task 28 whistles
	-- during the wait for distribution, not when the keeper releases.
	flank_save=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		m.rng=0x908e
		local whistled=false
		for tick=0x94e,3754 do
			if tick==3027 then m.set_piece.x,m.set_piece.y=-0x1500,0xe00 end
			m:advance(tick<3200 and flank_keys(tick) or (tick==3301 and 16 or 0))
			if tick==3589 then
				assert(m.score.goals[0]==0 and m.owner.is_goalkeeper and m.owner.has_ball)
				m.referee:on({event='blow_whistle',handler=function()
					assert(not whistled,'second restart whistle')
					whistled=true
				end})
			elseif tick>3589 then
				assert(whistled==(tick>=3681),'wrong whistle timing')
				if tick<3754 then assert(m.ball.speed==0,'early distribution') end
			end
		end
		assert(m.ball.x >>> 16==-6077 and m.ball.y >>> 16==3565,'drop after penalty save')
		assert(m.ball.speed==30 and m.ball.vx>0 and m.ball.vy<0,'expected a diagonal punt')
		for tick=3755,3830 do m:advance(0) end
		local ball<const> = m.ball
		assert(ball.x >>> 16==-3857 and ball.y >>> 16==1929 and ball.z >>> 16==1784,
			'keeper pass trajectory '..(ball.x >>> 16)..','..(ball.y >>> 16)..','..(ball.z >>> 16))
		m.scene:dispose()
	end,
	red_penalty_miss=function() box(1,false,false,true) end,
	red_penalty=function() box(1,true,false,true) end,
	penalty_scored=function() box(1,true) end,
	penalty_after_expiry=function() box(1,true,true) end,
	penalty_missed=function() box(0,false) end,
	save_and_throw=function() box(1,false) end,
	miss_after_expiry=function() box(0,false,true) end,
	seen_contact=function()
		local m<const> = field_entry(cup.new(0x13,0,0),6,1,3,0)
		local a<const>,v<const>,r<const> = m.players[3],m.players[21],m.referee
		m.flow:transition_to('/open_play');r.busy=false;r.x,r.y=0,0x1000<<16
		a.x,a.y,a.screen_x,a.screen_y=0x200,0x1000,0,100;v.x,v.y=0x220,0x1000
		r.facing=128;m.referee:judge_contact(a,v);assert(not m.set_piece)
		r.facing=0;a.screen_x=176;m.referee:judge_contact(a,v);assert(not m.set_piece)
		a.screen_x=0;r.busy=true;m.referee:judge_contact(a,v);assert(not m.set_piece)
		r.busy=false;m.referee:judge_contact(a,v)
		assert(m.set_piece.offender==a and m.set_piece.side==1)
		assert(m.stop_x==0x210 and m.stop_y==0x1000)
	end,
}}
