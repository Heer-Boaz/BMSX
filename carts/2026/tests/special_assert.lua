require('tests/football_world')
local assets<const> = require('bmsx/assets')
local captains<const> = require('content/portraits').captains
local camera<const> = require('video/camera')
local entry<const> = require('tests/special_entry')
local setup<const> = entry.pass
local match<const> = require('game/match')
local possession<const> = require('services/possession')
local controls<const> = require('game/controls')
local kick<const> = require('game/kick')

local fire<const> = function(v,sec,tick,move)
	local m<const> = entry.open_goal(sec,tick,v==2)
	if move then m.players[1].state_machines:dispatch(move) end
	local goals<const> = m.score.goals
	local home<const>,away<const> = goals[0],goals[1]
	match.advance(m,40)
	local g<const>,b<const> = m.special,m.ball
	assert(g and g.actor==m.players[1] and g.variant==v)
	local first,caption,total=0,0,0
	local clock<const> = m.score.fraction
	repeat
		match.advance(m,0)
		if total==4 then assert(captains[m.cup.pads[0].portrait]==assets.image_captain_0_knockdown_0_addr) end
		if g.graphic~=0 then first=first+1 end
		if g.caption~=0 then caption=caption+1 end
		assert(m.score.fraction==clock and m.score.seconds==sec,'clock during special')
		total=total+1
	until b.flags&0x100~=0 or total>300
	assert(first==(v==0 and 195 or (v==1 and 221 or 234)) and caption==110,'World cut to kick: '..first..' / '..caption)
	assert(not b.parked and m.owner==g.actor and not g.actor.has_ball)
	assert(b.speed==64 and b.heading==128 and b.flags&0x300==(v==2 and 0x300 or 0x100))
	assert(b.z//65536==(v==1 and 0x60 or 0x120))
	for i=1,400 do
		match.advance(m,0)
		if goals[0]~=home or b.flags&0x100==0 then break end
	end
	-- These positions beat the keeper to the plane. 7dbe preserves the
	-- power bits in a direct goal; 16f0c and the scoring task clear them after the goal wait.
	assert(goals[0]==home+1 and goals[1]==away and b.flags&0x100~=0)
	for i=1,29 do match.advance(m,0) end
	assert(b.flags&0x100~=0)
	match.advance(m,0)
	assert(b.flags&0x300==0 and not m.special)
	return m
end

-- World 2668: the same Hyper shot through the middle and against the post.
local cross<const> = function(y)
	local m<const> = setup(15,2668,false)
	local b<const> = m.ball
	m.owner.has_ball=false
	b.x,b.y,b.z=-0x19e0<<16,y<<16,0x120<<16
	b.flags,b.heading,b.speed=0x1300,128,64
	match.advance(m,0)
	-- Other players can still be kicking up turf after kickoff.
	local effects<const> = m.field_effects
	for i=1,effects.visible do
		local particle<const> = effects.draws[i]
		if particle.draw_x==b.x//65536 then return m,true end
	end
	return m,false
end

-- World 2668: centre the shot on the keeper. Only the random seed
-- before his skill check differs between the two recorded parries.
local parry<const> = function(seed,peak,landing)
	local m<const>,keeper<const>,ball<const> = entry.keeper_contact(0)
	keeper.x,keeper.y=-0x17ca,0xd2b
	keeper.fx,keeper.fy=keeper.x<<16,keeper.y<<16
	ball.x,ball.y,ball.vz=keeper.fx,keeper.fy,0
	m.teams[1].catch=4
	m.field_clock=2669-m.tick
	assert(possession.resolve_power_contact(m))
	ball:advance(2668)
	m.rng=seed
	keeper:update()
	assert(ball.heading==237 and ball.speed==32 and not keeper.has_ball)
	local highest=0
	for tick=2669,landing do
		ball:advance(tick)
		highest=math.max(highest,ball.z//65536)
		if tick<landing then assert(ball.z>0,'early bounce') end
	end
	assert(highest==peak and ball.z==0 and ball.speed==24,'parry arc '..highest)
	m.scene:dispose()
end

local offscreen_contact<const> = function()
	local m<const>,keeper<const>,ball<const> = entry.keeper_contact(2)
	keeper.x,keeper.y=-0x17dd,0xd19
	keeper.fx,keeper.fy=keeper.x<<16,keeper.y<<16
	ball.x,ball.y,ball.z=keeper.fx,keeper.fy,0x120<<16
	ball.vz=-0xd000
	camera.cut(m,1,0x9c)
	m.field_clock=2669-m.tick
	assert(possession.resolve_power_contact(m))
	return m,keeper,ball
end

-- Play out the goal, then buy extra time with both seats at the whistle.
local extend_after_shot<const> = function(initial,periods)
	local m<const> = fire(initial,20,0xb70)
	for i=1,2400 do
		if m:has_tag('live_play') then break end
		match.advance(m,0)
	end
	assert(m:has_tag('live_play'))
	controls.attach(m,m.cup.pads[1],1)
	m.credits=2*periods
	for period=1,periods do
		m.score.minutes,m.score.seconds=0,0
		for i=1,168 do match.advance(m,0) end
		match.advance(m,0x8080)
		for i=1,181 do match.advance(m,0) end
		assert(m:has_tag('live_play') and m.credits==2*(periods-period))
		local passer<const>,captain<const> = m.players[3],m.players[1]
		passer.x,passer.y,passer.target=0x800,0xe00,128
		captain.x,captain.y=-0x280,0xe00
		possession.claim(m,passer)
		m.ball.x,m.ball.y=passer.x<<16,passer.y<<16
		m.score.minutes,m.score.seconds=0,15
		if initial==2 then
			-- A second Hyper opportunity: tied, nonzero score on a sixteenth tick.
			m.score.goals[1]=m.score.goals[0]
			m.field_clock=0xb70-m.tick
		end
		kick.pass(m,passer,passer.x,passer.y,35,0x1500)
		assert(m:has_tag('shot_cutaway')==(period==periods),'automatic Super in extension '..period)
	end
	for i=1,300 do
		match.advance(m,0)
		if m.ball.flags&0x100~=0 then break end
	end
	assert(m.ball.flags&0x300==0x100,'expected a regular Super, not another Hyper')
	m.scene:dispose()
end

return {kind='unit',phase_cycles={second_extension=635040000,extension_after_hyper=635040000,bicycle=180000000,overhead=180000000,hyper=180000000,
	challenge=180000000,follow=180000000,central_super=180000000,refusals=220000000,keeper_box=150000000},tests={
	parry_recovery=function()
		local m<const>,keeper<const>,ball<const> = entry.keeper_contact(1)
		ball.contact_delay=32
		ball.x=keeper.fx
		assert(possession.resolve_power_contact(m))
		ball:advance(2668)
		keeper:update()
		local runner<const> = m.players[1]
		runner.x,runner.y=ball.x//65536,ball.y//65536
		possession.resolve_contacts(m)
		assert(runner.has_ball,'pass protection must not block a rebound')
		m.scene:dispose()
	end,
	high_parry=function() parry(0x1cef,694,2717) end,
	low_parry=function() parry(0x90f3,430,2702) end,
	hyper_net=function()
		local m<const>,trail<const> = cross(0xe00)
		assert(m.score.goals[0]==1 and trail)
		local phase<const> = m.chroma
		for i=1,8 do match.advance(m,0) end
		assert(m.chroma==(phase+8)%31,'Hyper colours froze in the net')
	end,
	hyper_post=function()
		local m<const>,trail<const> = cross(0xb10)
		assert(m.score.goals[0]==0 and m.ball.heading==0)
		assert(m.chroma==0 and not trail,'powered trail after hitting post')
	end,
	second_extension=function() extend_after_shot(0,2) end,
	extension_after_hyper=function() extend_after_shot(2,1) end,
	bicycle=function() fire(0,20,0xb6a) end,
	overhead=function() fire(1,5,0xb6b) end,
	hyper=function() fire(2,12,0xb70) end,
	challenge=function() fire(0,15,0xb6a,'standing_strike') end,
	follow=function() fire(1,15,0xb6b,'pass_follow') end,
	central_super=function()
		local m<const> = setup(20,0xb6a,false)
		match.advance(m,40)
		local ball<const>,keeper<const> = m.ball,m.players[22]
		repeat match.advance(m,0) until ball.flags&0x100~=0
		local start<const> = keeper.x
		for i=1,120 do
			match.advance(m,0)
			if ball.flags&0x100==0 then break end
		end
		assert(keeper.x>start and ball.speed==32 and ball.heading==254 and m.score.goals[0]==0,
			'keeper comes out to parry the central Super')
	end,
	refusals=function()
		for i=1,9 do
			local m<const> = setup(i==1 and 4 or (i==2 and 21 or 15),0xb6a,false)
			local a<const>,r<const> = m.owner,m.players[1]
			if i==3 then m.super_wait_periods=2
			elseif i==4 then r.captain=false
			elseif i==5 then r.x=-0x1200
			elseif i==6 then r.y=0x1900
			elseif i==7 then r.state_machines:dispatch('captain_strike')
			elseif i==9 then r.state_machines:dispatch('receive_ball') end
			kick.pass(m,a,a.x,a.y,i==8 and 32 or 35,i==8 and 0x800 or 0x1500)
			assert(not m.special and m.ball.kicks~=0)
			m.scene:dispose()
		end
	end,
	-- World flank-shot: force the contact at 2668, then let both actors run.
	hyper_full_field=function()
		local m<const>,keeper<const>,ball<const> = offscreen_contact()
		for tick=2669,2769 do
			if tick==2674 then
				for i=1,11 do m.field_effects:spray(i,0xe00,0) end
			end
			match.advance(m,0)
			assert(m.net.graphic==0,'late second strike after the keeper hit the net')
			if tick==2690 then assert(ball.x//65536==-0x1e00,'keeper rebound slowed by the mesh') end
			if tick==2767 then assert(m.score.goals[0]==1 and ball.x//65536==-0x2806) end
		end
		m.scene:dispose()
	end,
	hyper_offscreen=function()
		local m<const>,keeper<const>,ball<const> = offscreen_contact()
		for tick=2669,2786 do
			match.advance(m,0)
			if tick==2674 then assert(keeper.x==-6925 and keeper.z==185,'offscreen carry') end
			if tick==2689 then
				assert(not ball.parked and keeper.z==398,'rebound')
				assert(m.field_effects.visible==1 and m.net.graphic~=0,'only the net stretches on impact')
			end
			if tick==2690 then
				local debris = false
				for i=1,m.field_effects.visible do
					if m.field_effects.draws[i].draw_x < -0x1e00 then debris=true end
				end
				assert(debris,'missing debris')
			end
			if tick==2689 or tick==2737 then assert(m.scroll_x==-284,'net shake') end
			if tick==2766 then assert(keeper.z==0 and m.score.goals[0]==0) end
			if tick==2767 then assert(m.score.goals[0]==1,'score after second landing') end
			if tick==2785 then assert(m.scroll_x==-294,'camera moved during shake') end
		end
		assert(m.scroll_x==-306 and m.scroll_y==141,'camera did not resume')
		m.scene:dispose()
	end,
	keeper_box=function()
		for which=0,2 do
			local m<const>,a<const>,b<const> = entry.keeper_contact(which)
			assert(not possession.resolve_power_contact(m) and b.flags&0x100~=0,'half-open right edge')
			b.x=(a.x+39)<<16
			m.rng=0x9630 -- 1fbc -> low nibble 6; team threshold decides, not a goal at issue.
			if which==0 then m.teams[1].catch=0 end
			assert(possession.resolve_power_contact(m) and not b.parked)
			a:update()
			if which==1 then
				assert(m.owner==a and not a.has_ball and b.speed==32 and b.flags&0x300==0)
			else
				assert(m.score.goals[0]==0 and b.parked)
				-- The push to the goal line is not part of the 90 compression
				-- poses. The goal is awarded on the turn after the final pose.
				local compressed = 0
				for i = 1, 300 do
					if m.score.goals[0]~=0 then break end
					if which == 0 then
						if a.x <= -0x1900 then compressed = compressed + 1 end
						assert(a.squeeze == compressed and a.dust == 346 - compressed)
						assert(m.score.goals[0] == 0 and b.parked)
					end
					match.advance(m, 0)
				end
				if which == 0 then assert(compressed == 90 and a.squeeze == nil) end
				assert(m.score.goals[0]==1 and not b.parked)
				if which==2 then
					for i=1,60 do match.advance(m,0) end
					assert(a.graphic==0x1182,'stripped pose through celebration')
				end
			end
			m.scene:dispose()
		end
	end,
}}
