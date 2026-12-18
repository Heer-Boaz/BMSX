local recall<const> = require('game/formation').recall
local orders<const> = require('game/orders')
local field_flag<const> = require('actors/field_flag')
local field_flags<const> = require('game/field_flags')
local contact<const> = require('rules/contact')
local portrait<const> = require('game/captain_portrait')
local progression<const> = require('cartlib/progression')
local clock<const> = require('cartlib/clock')
local timeline_component<const> = require('cartlib/timeline/timeline_component')
local world_object<const> = require('cartlib/world/world_object')
local prefab<const> = require('cartlib/world/prefab')
local scene_library<const> = require('cartlib/world/scene_library')
local ball_actor<const> = require('actors/ball/ball')
local ball_flags<const> = require('rules/ball_flags')
local possession<const> = require('services/possession')
local goalkeeper_actor<const> = require('actors/goalkeeper/goalkeeper')
local stands<const> = require('game/stands')
local footballer_actor<const> = require('actors/footballer/footballer')
local switches<const> = require('game/switches')
local relations<const> = require('game/relations')
local crowd<const> = require('components/crowd')
local field_effects<const> = require('components/field_effects')
local special<const> = require('game/special_shot')
local ending_camera<const> = require('game/ending_camera')
local medal_presenter<const> = require('game/medal_presenter')
local restart_kind<const> = require('rules/restart_kind')
local officiating<const> = require('rules/officiating')
local set_piece<const> = require('game/set_piece')
local goal_line<const> = require('game/goal_line')
local touchline<const> = require('game/touchline')
local restarts<const> = require('game/restart_sequence')
local referee<const> = require('actors/referee/referee')
local score<const> = require('game/score')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local penalties<const> = require('game/penalties')
local panels<const> = require('game/coach_panels')
local piet<const> = require('actors/piet')
local goal_sequence<const> = require('game/goal_sequence')
local celebration<const> = require('actors/celebration/director')
local flow<const> = require('game/match_flow')
local finish<const> = require('game/full_time')
local net<const> = require('actors/goal_net')
local camera<const> = require('video/camera')
local goal_camera<const> = require('video/goal_camera')

local join_station<const> = require('actors/join_station')
local controls<const> = require('game/controls')
local teams<const> = require('game/teams')

local opening<const> = require('content/match_opening')
local fixture<const> = {entry_tick = opening.entry_tick}
setmetatable(fixture, { __index = world_object })

function fixture.register()
	flow.register()
	join_station.register()
	ball_actor.register()
	net.register()
	referee.register()
	piet.register()
	goal_sequence.register()
	restarts.register()
	special.register()
	ending_camera.register()
	medal_presenter.register()
	celebration.register()
	penalties.register()
	finish.register()
	footballer_actor.register()
	goalkeeper_actor.register()
	prefab.define({
		def_id = 'match',
		class = fixture,
		components = {timeline_component.new,field_effects.new,crowd.new,fsm_component.factory({'match_flow','goal_sequence','penalty_sequence','full_time','restart_sequence','special_shot','ending_camera','medal_presenter'})},
		defaults = {
			order_time=0,prompt_ticks=0,tick=fixture.entry_tick, stand_zone=-1, credits=0, pending_chimes=0, chime_wait=0, keys=0, roster_revision=0,
			stop_x=0, stop_y=0,
			penalty_top_port=0, penalty_bottom_port=0,
			order_label_tick=-1,
			history=0, super_wait_periods=0, chroma=0, whiteout=0, foot_sound_phase=0,
		},
	})
	-- Field order is independent of the World's active-object order. Even
	-- a sent-off player keeps the same scene member until the final whistle.
	local objects<const> = {
		{member_id='match', definition_id='match'},
		{member_id='ball', definition_id='ball'},
		{member_id='net', definition_id='goal_net'},
		{member_id='referee', definition_id='referee'},
		{member_id='piet', definition_id='piet'},
		{member_id='join_1', definition_id='join_station', options={port=0}},
		{member_id='join_2', definition_id='join_station', options={port=1}},
	}
	for side=0,1 do
		for slot=0,10 do
			objects[#objects+1] = {
				member_id = 11*side+slot+1,
				definition_id = slot==10 and 'goalkeeper' or 'footballer',
				options = {side=side, slot=slot},
			}
		end
	end
	field_flag.register(objects)
	touchline.register(objects)
	goal_line.register(objects)
	scene_library.register('fixture', {objects=objects})
end

function fixture.new(cup,away,round,difficulty,turf,rng,field_clock)
	local scene<const> = scene_library.instantiate('fixture', {
		match={cup=cup,away=away,round=round,difficulty=difficulty,turf=turf,rng=rng,field_clock=field_clock},
	})
	return scene.members.match
end

-- Construct the teams before the slot initializers read their formation.
function fixture:initialize()
	local cup<const> = self.cup
	self.teams = {
		[0]=teams.select(cup.side==0 and cup.country or self.away,0),
		[1]=teams.select(cup.side==1 and cup.country or self.away,1),
	}
	self.players = {}
	self.stations = {}
	self.score,self.tracking = score.new(cup),camera.new()
	self.replay={first=0,last=-1,cursor=0,previous=false,show=false,cover=0,
		view={tracking=camera.new(),round=self.round,turf=self.turf,crowd={}}}
	camera.cut(self,0,160)
	self.flags={visible={},count=0,shadow={},cloth={}}
	self.bench,self.goal_line = {coaches={}},{order={},count=0}
	self.ranks,self.landing = {[0]={},[1]={}},{[0]={},[1]={}}
	self.rank_dist,self.pass_cursor = {},{[0]=0,[1]=0}
end

function fixture:unbind()
	-- The paid seats survive a fixture; their actor references do not.
	for port=0,1 do
		local pad<const> = self.cup.pads[port]
		pad.actor,pad.receiver,pad.captain=nil,nil,nil
		pad.left,pad.right,pad.leader=nil,nil,nil
	end
	stands.silence()
	progression.unmount(self)
end

function fixture:bind()
	self.flow = self.state_machines:get_machine('match_flow')
	self.restarts = self.state_machines:get_machine('restart_sequence')
	local format<const> = self.cup.format
	progression.mount(self,format.program,self.cup.progression)
	if not progression.get(self,'round') then progression.set(self,'round',self.round) end
	self.is_final=progression.matches(self,format.final)
	self.flags.flight=self.timelines:register('loose_flag',field_flags.flight)
	self.restart_sign = self.timelines:get('restart_sign')
	self.timelines:register('goal_pan', goal_camera.centre)
end

function fixture:onspawn()
	local members<const>,cup<const> = self.scene.members,self.cup
	self.ball,self.referee,self.net = members.ball,members.referee,members.net
	self.piet = members.piet
	for i=1,22 do self.players[i]=members[i] end
	for side=0,1 do
		local team<const> = self.teams[side]
		panels.bind(self.timelines, self.score.panels[side], team.coach)
		team.goalkeeper=self.players[side*11+11]
		-- 7A52–7A82: the ball and pass lists start in field-slot order.
		local ranks<const>,landing<const> = self.ranks[side],self.landing[side]
		for slot=1,4 do
			local runner<const> = self.players[side*11+slot]
			ranks[slot],landing[slot]=runner,runner
		end
	end
	for i=1,22 do
		local footballer<const> = self.players[i]
		if not footballer.is_goalkeeper then
			footballer.mark=self.ball
			footballer.work_mark=self.players[(1-footballer.side)*11+1]
		end
		footballer.scale,footballer.screen_x,footballer.screen_y=camera.project(self,footballer.x,footballer.y,footballer.draw_z)
	end
	for port=0,1 do
		local controller<const> = cup.pads[port]
		controller.goals=0;controller.fouls=0
		if controller.side>=0 then controls.attach(self,controller,controller.side) end
	end
	for side=0,1 do
		local team<const> = self.teams[side]
		if team.count==0 then teams.adjust(self,side,nil,1) end
		team.goalkeeper:open_field()
	end
end

-- Boundary calls and fouls both take the ball out of play immediately,
-- before any later field slot can award another restart.
function fixture:stop_for_restart(path,restart)
	self.set_piece=restart
	self.flow:transition_to(path)
	self.ball.flags=self.ball.flags|ball_flags.stopped
	self.ball.exit_x = nil
end

function fixture:award_foul(offender,opponent,heading)
	-- C0EA/C188 suppress the short crowd call during these reactions.
	if stands.short_reaction and opponent.hit_flags~=contact.bounce and opponent.hit_flags~=contact.pinned then
		self:emit('crowd_foul')
	end
	-- 2081e: the formation starts from the actual midpoint until 17dd6.
	self.stop_x,self.stop_y=(offender.x+opponent.x) >>> 1,(offender.y+opponent.y) >>> 1
	local x<const>,y<const> = officiating.spot(self.stop_x,self.stop_y)
	-- 207F2: latch one penalty record at contact, before a possible join.
	local team<const> = self.teams[offender.side]
	self:stop_for_restart('/foul',{
		kind=restart_kind.foul, side=1-offender.side, offender=offender,
		officiated=team.count==0 and team or self.cup.pads[offender.last_port],
		x=x, y=y, heading=(heading+16)&0xe0,
	})
	self.state_machines:dispatch('review_foul')
end

local advance_play<const> = function(match,keys)
	if not match.shootout then camera.advance_scroll(match) end
	if match.tick<0 then
		if match.tick>=opening.flags_tick then score.flags(match.score) end
		match.flow:update()
		return true
	end
	if not match:has_tag('penalty_scene') then
		score.flags(match.score)
		for port=0,1 do
			local controller<const> = match.cup.pads[port]
			if controller.actor then portrait.update(match.timelines,controller,controller.captain.face) end
		end
		if match.special then special.advance(match) end
	end
	-- A finishing scene owns its last turn. Run the ordered field outside
	-- the FSM update so later slots observe a foul or a catch immediately.
	local field_turn<const> = match:has_tag('field_turn')
	if match.flow.active_frame_work then match.flow:update() end
	if not field_turn then return true end
	local ball<const> = match.ball
	local restart<const> = match.set_piece
	if not match:has_tag('await_kickoff') then
		camera.track_field(match)
		if match.special then special.publish(match) end
		controls.steer(match, keys, not restart or restart.kind~=restart_kind.foul)
	end
	local serving<const> = match:has_tag('keeper_service')
	-- 20cc6 precedes 23334: the referee and bench share the field RNG.
	match.referee.state_machines:update_clock(clock.gameplay)
	touchline.advance(match)
	goal_line.advance(match)
	local field_clock_tick<const> = (match.tick+match.field_clock)&65535 -- phase of the 16-bit F3 field clock on entry
	local cutaway<const> = match.special
	local receiver<const> = cutaway and cutaway.director.current_id ~= 'idle' and cutaway.actor
	for i=1,22 do
		local footballer<const> = match.players[i]
		if footballer.sent_off then goto next_slot end
		local busy
		local taking = footballer.assignment
		if footballer==receiver then busy=true
		else
			if taking and footballer.restart_director.active_frame_work then
				footballer.restart_director:update()
				if footballer.sent_off then goto next_slot end
				-- 17A30 / 247A6 jump straight into the ordinary field turn.
				taking=footballer.assignment
			end
			if not taking then busy=footballer:update(match,field_clock_tick) end
		end
		-- 6760/c73e: projected X feeds the next positioning decision.
		-- cd46 slides draw on the ground even while their contact Z is 1.
		camera.publish_actor(match,footballer)
		if footballer.is_goalkeeper then
			footballer:publish_pose()
		-- 136B6 → BC98 → C73E: restart runs also use this turn’s projection.
		elseif not taking or footballer:has_tag('restart_run') then
			if not busy then footballer:animate(match) end
			footballer:publish_pose()
		end
		if footballer.control and match:has_tag('shot_cutaway') then
			if match.special.actor.slot>footballer.slot then special.advance(match);special.publish(match) end
			return true
		end
		::next_slot::
	end
	-- No decision reads these records before the end of the opening wait.
	if not ball.parked then
		if match.tick>=opening.release_tick-1 then relations.rank(match,match.ranks,ball.x >>> 16,ball.y >>> 16,true) end
		if ball.flags&ball_flags.powered~=0 then possession.resolve_power_contact(match)
		elseif ball.flags & ball_flags.boundary_mask == 0 and not match:has_tag('regroup') then possession.resolve_contacts(match) end
		if not ball.parked then
			-- 7c82/827e tests the ball before its travel; task 28
			-- consumes the contact at its next field turn.
			local official<const> = match.referee
			if ball.speed>16 and not official.busy and (ball.z>>16)<448
				and (((ball.x >>> 16)-(official.x >>> 16)+40)&65535)<80
				and (((ball.y >>> 16)-(official.y >>> 16)+32)&65535)<64 then
				official.state_machines:dispatch('ball_contact')
			end
			ball:advance(field_clock_tick)
		end
	end
	if not serving and match:has_tag('keeper_service') then
		match.stop_x,match.stop_y=ball.x >>> 16,ball.y >>> 16
		recall(match)
	end
	local pending<const> = match.set_piece
	local foul<const> = pending and pending.kind==restart_kind.foul
	if not ball.parked then
		if not foul then
			local live<const> = match:has_tag('live_play')
			if live then stands.zone(match) end
			if ball:resolve_boundaries(live) then score.award(match, field_clock_tick) end
		end
		ball:animate(match,field_clock_tick)
	end
	-- A keeper can already have awarded the restart in his own slot (12A34).
	if ball.exit_x and match:has_tag('live_play') then
		set_piece.resolve_exit(match)
	elseif pending and not serving and match.restarts.active_frame_work then
		match.restarts:update()
	end
	return true
end

function fixture.advance(match,keys)
	match.highlight=0
	local had_credit<const> = match.credits > 0
	local pressed<const>,changed<const> = switches.sample(match,keys)
	-- The live field keeps moving under both wipes until the tape owns the picture.
	if match.replay.show then
		-- 1051A: only the releasing controller can skip, not a dribbling scorer.
		local pad<const> = match.ball.released_by
		if pad and pressed&(16<<pad.shift)~=0 and match:has_tag('replay_skippable') then
			match.state_machines:dispatch('skip_replay')
		else
			match.state_machines:update_clock(clock.gameplay)
		end
		match.tick=match.tick+1
		return true
	end
	local timer<const> = match.score
	local expired<const> = timer.minutes==0 and timer.seconds==0 and not match:has_tag('defer_whistle')
	if not match.result and not expired then
		-- 1F5D0 runs before the stations. The opening whistle (3C40)
		-- spends the first tick; a paid entry also runs during a stoppage.
		if timer.fraction==score.paid_entry or (match.ball.flags&ball_flags.powered==0
			and (match.tick==opening.release_tick or match:has_tag('live_play'))) then
			score.clock(timer)
		end
		local selecting<const> = orders.poll(match,keys,pressed,changed)
		if match.cup.pads[0].side < 0 then match.stations[0]:advance(pressed,had_credit) end
		if match.cup.pads[1].side < 0 then match.stations[1]:advance(pressed,had_credit) end
		-- 2DEEE holds the introduction only. During play the field keeps
		-- running and the taker waits for both stations to finish.
		if selecting and match:has_tag('await_kickoff') then
			match.field_clock=(match.field_clock+1)&65535
			return true
		end
	end
	if not match.shootout then match.crowd:advance() end
	local redraw
	if match.result then
		redraw=finish.advance(match,pressed)
	elseif expired then
		finish.begin(match)
		redraw=true
	else
		redraw=advance_play(match,keys)
	end
	-- Task 40 (775A) samples the field after the players and ball.
	-- New trails draw immediately; retiring slots are busy until this turn.
	local effects<const> = match.field_effects
	if effects.used ~= 0 or effects.visible ~= 0 then effects:advance() end
	-- 4D runs after 40: the camera shifts now, debris launches next turn.
	if effects.shake.playing then match.timelines:advance('net_shake') end
	match.tick=match.tick+1
	return redraw
end
return fixture
