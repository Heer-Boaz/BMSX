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
local cues<const> = require('audio/field_cues')
local match_phase<const> = require('rules/match_phase')
local stands<const> = require('game/stands')
local sound<const> = require('game/sound')
local footballer_actor<const> = require('actors/footballer/footballer')
local switches<const> = require('game/credit')
local relations<const> = require('game/relations')
local field_effects<const> = require('components/field_effects')
local special<const> = require('game/special_shot')
local ending_camera<const> = require('game/ending_camera')
local medal_presenter<const> = require('game/medal_presenter')
local restart_clips<const> = require('content/restart_presentation')
local restart_kind<const> = require('rules/restart_kind')
local set_piece<const> = require('game/set_piece')
local goal_line<const> = require('game/goal_line')
local touchline<const> = require('game/touchline')
local card_scene<const> = require('game/card_scene')
local discipline<const> = require('game/discipline')
local referee<const> = require('actors/referee/referee')
local score<const> = require('game/score')
local fsm_component<const> = require('cartlib/fsm/fsm_component')
local penalties<const> = require('game/penalties')
local goal_presentation<const> = require('game/goal_presentation')
local goal_sequence<const> = require('game/goal_sequence')
local celebration<const> = require('actors/celebration/director')
local restart<const> = require('game/goal_restart')
local finish<const> = require('game/full_time')
local net<const> = require('actors/goal_net')
local camera<const> = require('video/camera')

local join_station<const> = require('actors/join_station')
local controls<const> = require('game/controls')
local teams<const> = require('game/teams')
local random<const> = require('game/random').advance

local fixture<const> = {}
setmetatable(fixture, { __index = world_object })

function fixture.register()
	join_station.register()
	ball_actor.register()
	net.register()
	referee.register()
	goal_sequence.register()
	card_scene.register()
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
		components = {timeline_component.new,field_effects.new,fsm_component.factory({'goal_sequence','penalty_sequence','full_time','card_scene','special_shot','ending_camera','medal_presenter'})},
		defaults = {
			tick=-69, stand_zone=-1, credits=0, keys=0, roster_revision=0, phase=match_phase.field_entry,
			line_pending=false, stop_x=0, stop_y=0, scroll_x=0, scroll_y=160, spectators=0,
			crowd_frame=0, cheer=-1, history=0, skill=0, chroma=0, foot_sound_phase=0,
		},
	})
	-- Field order is independent of the World's active-object order. Even
	-- a sent-off player keeps the same scene member until the final whistle.
	local objects<const> = {
		{member_id='match', definition_id='match'},
		{member_id='ball', definition_id='ball'},
		{member_id='net', definition_id='goal_net'},
		{member_id='referee', definition_id='referee'},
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
		[0]=teams.select(cup.side==0 and cup.country or self.away,0,self.difficulty),
		[1]=teams.select(cup.side==1 and cup.country or self.away,1,self.difficulty),
	}
	self.players = {}
	self.stations = {}
	self.score,self.tracking = score.new(),camera.new()
	self.bench,self.goal_line = {coaches={}},{order={},count=0}
	self.ranks,self.landing = {[0]={},[1]={}},{[0]={},[1]={}}
	self.rank_dist,self.pass_cursor = {},{[0]=0,[1]=0}
end

local restart_voice<const> = function(match,event,emitter,cue)
	sound.play(cue)
end

function fixture:unbind()
	progression.unmount(self)
end

function fixture:bind()
	self:on({event='restart_voice',handler=restart_voice})
	self:on({event='appoint_taker',handler=set_piece.appoint})
	local format<const> = self.cup.format
	progression.mount(self,format.program,self.cup.progression)
	if not progression.get(self,'round') then progression.set(self,'round',self.round) end
	self.is_final=progression.matches(self,format.final)
	for _, sign in pairs(restart_clips.restarts) do
		self.timelines:register('restart_sign', sign.def)
	end
	self.restart_sign = self.timelines:get('restart_sign')
end

function fixture:onspawn()
	local members<const>,cup<const> = self.scene.members,self.cup
	self.ball,self.referee,self.net = members.ball,members.referee,members.net
	for i=1,22 do self.players[i]=members[i] end
	for side=0,1 do
		local team<const> = self.teams[side]
		goal_presentation.bind_coach(self.timelines, self.score.panels[side], team.coach)
		team.goalkeeper=self.players[side*11+11]
	end
	for i=1,22 do
		local footballer<const> = self.players[i]
		if not footballer.is_goalkeeper then footballer.work_mark=self.players[(1-footballer.side)*11+1] end
		footballer.scale,footballer.screen_x,footballer.screen_y=camera.project(self,footballer.x,footballer.y,footballer.draw_z)
	end
	cup.pads[0].actor=nil;cup.pads[1].actor=nil
	for port=0,1 do
		local controller<const> = cup.pads[port]
		controller.captain=nil;controller.goals=0;controller.fouls=0
		if controller.side>=0 then controls.attach(self,controller,controller.side) end
	end
	if cup.pads[0].actor and cup.pads[1].actor then self.score.minutes=3;self.score.seconds=0 end
end

-- Boundary calls and fouls both take the ball out of play immediately,
-- before any later field slot can award another restart.
function fixture:stop_for_restart(phase,restart)
	self.phase,self.set_piece=phase,restart
	self.ball.flags=self.ball.flags|ball_flags.stopped
	self.line_pending=false
end

function fixture:award_foul(offender,opponent,heading)
	sound.play(cues.foul_contact)
	local x<const> = (offender.x+opponent.x)//2
	local y<const> = (offender.y+opponent.y)//2
	self.stop_x=math.max(-0x1900,math.min(0x1900,x))
	self.stop_y=math.max(0x200,math.min(0x1800,y))
	self:stop_for_restart(match_phase.foul,{
		kind=restart_kind.foul, side=1-offender.side, offender=offender,
		officiated=self.teams[offender.side].count>0 and self.cup.pads[offender.last_port],
		x=self.stop_x, y=self.stop_y, heading=(heading+16)&0xe0,
	})
end

function fixture.advance(match,keys)
	local pressed<const> = switches.sample(match,keys)
	if match.phase ~= match_phase.full_time then
		if match.cup.pads[0].side < 0 then match.stations[0]:advance(pressed) end
		if match.cup.pads[1].side < 0 then match.stations[1]:advance(pressed >> 8) end
	end
	local effects<const> = match.field_effects
	if effects.used ~= 0 or effects.visible ~= 0 then effects:advance() end
	-- 72be counts visible game ticks (not presentations); 2c5ce runs
	-- its own eight-frame program even when the stand leaves the screen.
	if not match.shootout then
		if camera.field_edge(match.tracking,match.scroll_y,432)<208 then
			match.spectators=(match.spectators+1)&31
			if match.spectators&7==0 and match.cheer<0 then match.crowd_frame=match.spectators>>3 end
		end
		if match.cheer>=0 then
			if match.cheer&7==0 then match.crowd_frame=4+(match.cheer>>3) end
			match.cheer=(match.cheer+1)&63
		end
	end
	if match.phase==match_phase.full_time then
		local redraw<const> = finish.advance(match,pressed)
		match.tick=match.tick+1
		if not match.result then return redraw end
		local scene<const> = match.result.director.current_id
		if scene=='retry' or scene=='next_game' then
			local round,away,level,turf=progression.get(match,'round'),match.teams[1-match.cup.side].id,match.difficulty,match.turf
			if scene=='next_game' then
				-- 3dd4 / 2f3a4 / 6e30: victory raises the CPU level and
				-- rolls a different field colour, not another paid credit.
				away=match.result.next_team
				level=math.min(32,level+2+math.min(8,math.abs(match.score.goals[0]-match.score.goals[1])))
				turf=random(match)%3;if turf==match.turf then turf=(turf+1)%3 end
			else level=math.max(3+2*(round-1),level-4) end
			match.scene:dispose()
			local next<const> = fixture.new(match.cup,away,round,level,turf,match.rng,(match.field_clock+match.tick+69)&65535)
			next.credits=match.credits;next.keys=keys
			return true,next
		end
		return redraw
	end
	if match.phase==match_phase.regulation_penalty then
		discipline.penalty(match);score.flags(match.score);match.tick=match.tick+1;return true
	end
	if match.score.minutes==0 and match.score.seconds==0 and match.phase~=match_phase.foul and match.phase~=match_phase.super_shot_cutaway and match.phase~=match_phase.keeper_impact then
		finish.begin(match);match.tick=match.tick+1;return true
	end
	if match.tick<0 then
		if match.tick==-66 then stands.start(0x3c);stands.start(0x6b) end -- 3ba6, 3bb0
		if match.tick>=-64 then score.flags(match.score) end
		score.opening(match);match.tick=match.tick+1;return true
	end
	score.flags(match.score)
	for port=0,1 do
		local controller<const> = match.cup.pads[port]
		if controller.actor then portrait.update(match.timelines,controller,controller.captain.face) end
	end
	if match.special then special.advance(match) end
	if match.phase==match_phase.goal_celebration then return restart.advance(match) end
	if match.phase==match_phase.super_shot_cutaway or match.phase==match_phase.keeper_impact then
		camera.follow(match)
		camera.latch(match.tracking)
		if match.phase==match_phase.keeper_impact then match.impact.state_machines:update_clock(clock.gameplay)
		else
			-- 11360/113a0: existing keeper actions can finish, but no
			-- new intercept is planned during the receiver's cutaway.
			for side=0,1 do
				local goalkeeper<const> = match.teams[side].goalkeeper
				goalkeeper:update();goalkeeper:publish_pose()
			end
			special.publish(match)
		end
		if match.phase~=match_phase.super_shot_cutaway or match.special.light~=0 then
			touchline.advance(match);goal_line.advance(match)
			for i=1,22 do camera.publish_actor(match,match.players[i]) end
		end
		match.tick=match.tick+1;return true
	end
	local ball<const> = match.ball
	-- 3be6..3c34 / 23d72: two opening presentation waits. On this
	-- US-FRA route control and the normal camera task start together,
	-- 242 game ticks after the original field-player entry.
	if match.phase==match_phase.field_entry then score.opening(match) end
	if match.tick==242 then
		match.phase=match_phase.open_play
		for i=1,22 do
			local footballer<const> = match.players[i]
			if not footballer.is_goalkeeper then footballer.target=footballer.facing;footballer.last_face=footballer.facing end
		end
	end

	if match.phase==match_phase.open_play and ball.flags&ball_flags.powered==0 then score.clock(match.score) end
	if match.phase~=match_phase.field_entry then
		local c<const> = match.tracking
		local optics<const> = match.phase==match_phase.foul or c.regular
		if match.phase==match_phase.foul then
			local cutaway<const> = match.set_piece
			if cutaway.restart then camera.settle(c,64,152,344)
			elseif cutaway.closeup then camera.settle(c,192,120,600) end
		elseif c.regular then c.regular=not camera.settle(c,128,120,344) end
		camera.follow(match)
		if optics or c.projected_height~=c.height then camera.latch(c) end
		if match.special then special.publish(match) end
		for port=0,1 do
			local controller<const> = match.cup.pads[port]
			if controller.actor then
				local command<const> = (~(keys>>controller.shift))&63
				if match.phase~=match_phase.foul then relations.select(match,controller,command&15) end
				local footballer<const> = controller.actor
				footballer.last_command=footballer.command;footballer.command=command
			end
		end
	end
	local previous_phase<const> = match.phase
	touchline.advance(match)
	goal_line.advance(match)
	-- 9c4: release the official 79 turns after the kickoff banner.
	if match.phase~=match_phase.field_entry or match.tick>118+79 then
		match.referee.state_machines:update_clock(clock.gameplay)
	elseif match.tick==118+79 then
		match.referee.state_machines:dispatch('opening_signal')
	end
	local field_clock_tick<const> = (match.tick+match.field_clock)&65535 -- phase of the 16-bit F3 field clock on entry
	local cutaway<const> = match.special
	local receiver<const> = cutaway and cutaway.director.current_id ~= 'idle' and cutaway.actor
	for i=1,22 do
		local footballer<const> = match.players[i]
		if footballer.sent_off then goto next_slot end
		local busy
		local taking<const> = footballer.assignment
		if footballer==receiver then busy=true
		elseif taking then footballer.restart_director:update()
		else busy=footballer:update(match,field_clock_tick) end
		-- 6760/c73e: projected X feeds the next positioning decision.
		-- cd46 slides draw on the ground even while their contact Z is 1.
		camera.publish_actor(match,footballer)
		if footballer.is_goalkeeper then
			footballer:publish_pose()
		elseif not taking then
			if not busy then footballer:animate(match) end
			footballer:publish_pose()
		end
		if footballer.control and match.phase==match_phase.super_shot_cutaway then
			if match.special.actor.slot>footballer.slot then special.advance(match);special.publish(match) end
			match.tick=match.tick+1;return true
		end
		::next_slot::
	end
	-- No decision reads these records before the end of the opening wait.
	if not ball.parked then
		if match.tick>=241 then relations.rank(match,match.ranks,ball.x//65536,ball.y//65536,true) end
		if match.phase~=match_phase.keeper_possession and ball.flags&0xa000==0x2000 then ball.land_ticks=ball.land_ticks-1 end
		if ball.flags&ball_flags.powered~=0 then possession.resolve_power_contact(match)
		elseif match.phase~=match_phase.keeper_possession and match.phase~=match_phase.ball_out and match.phase~=match_phase.foul and ball.flags&0xe0==0 then possession.resolve_contacts(match) end
		if not ball.parked then
			ball:advance(field_clock_tick)
			if ball.flags&ball_flags.hyper~=0 then
				local sc<const> = camera.project(match,ball.x//65536,ball.y//65536,ball.z//65536)
				if sc>0 and sc<=0x80000 then match.chroma=(match.chroma+1)%31 end
			end
		end
	end
	if match.phase==match_phase.keeper_possession and previous_phase~=match_phase.keeper_possession then
		match.stop_x,match.stop_y=ball.x//65536,ball.y//65536
		for i=1,22 do if not match.players[i].is_goalkeeper then match.players[i].place=1 end end
	end
	if match.phase==match_phase.open_play and not ball.parked then stands.zone(match) end
	-- 7d12..7dcc, the ball centre enters a 0x100-deep end plane.
	local x<const>,y<const>,z<const> = math.abs(ball.x//65536),ball.y//65536,ball.z//65536
	if not ball.parked and match.phase==match_phase.open_play and ball.flags&0xe0==0 and x>0x1a00 and x<0x1b00 and y>=0xb00 and y<0x1100 and z<=0x260 then
		if y<0xb20 or y>0x10e0 or z>0x240 then
			-- 7d80 / 85f4: the post/crossbar reflects horizontal flight.
			ball.flags=ball.flags&0xfcff
			ball.x=((ball.x<0 and -0x19ff or 0x19ff)<<16)|(ball.x&65535)
			ball.heading=(128-ball.heading)&255
		else score.award(match,field_clock_tick) end
	elseif not ball.parked and match.phase~=match_phase.foul then
		-- 7eb4: only the first crossing owns the restart. The ball can
		-- still roll and hit the outer barrier or a pitch attendant.
		if ball.flags&0xe0==0 then
			local out=0
			if ((y-0x100)&65535)>0x1800 then out=0x40 elseif x>0x1a00 then out=ball_flags.past_goal_line end
			if out~=0 then
				ball.flags=ball.flags|out;match.line_x,match.line_y=ball.x//65536,y;match.line_pending=true
			end
		end
		if y<=0 or y>=0x1c00 then
			ball.y=((y<=0 and 0 or 0x1c00)<<16)|(ball.y&65535)
			ball.heading=(-ball.heading)&255;ball.speed=ball.speed>>1
		end
	end
	-- An out during 1217e is pending until 12a34 releases the keeper.
	if match.phase==match_phase.open_play and match.line_pending then
		if ball.flags&0x60~=0 then set_piece.begin(match) else match.line_pending=false end
	elseif previous_phase==match_phase.ball_out and match.phase==match_phase.ball_out then set_piece.advance(match)
	elseif match.phase==match_phase.foul then discipline.advance(match) end
	match.tick=match.tick+1;return true
end
return fixture
