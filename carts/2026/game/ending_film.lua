local actors<const> = require('game/ending_cast')
local opening<const> = { 'film_lap', 'film_medals', 'film_exchange' }
local camera<const> = require('video/camera')
local begin<const> = function(match,f)
	local k<const> = f.ending
	f.start=k==3 and 222 or 218
	f.waiting=0;f.posing=0;f.go=false;f.fade_request=false;f.dark=false
	f.mixer=0x7707;f.divider=1;f.exiting=false;f.retired=false
	match.ball.x,match.ball.y=0,0xe80<<16;f.traded={}
	f.camera=match.state_machines:get_machine('ending_camera')
	f.opening_turn=k==1 and 17 or 19
	f.marshal={x=0,y=0,slot=0,kit=0,film_model=0}
	local c<const> = camera.new()
	match.tracking=c;c.lock=match.ball;c.locked=false
	match.scroll_x=k==2 and (match.cup.side==0 and 416 or -416) or 0
	match.scroll_y=k==2 and 0x110 or (k==3 and 368 or 0)
	local body<const> = k==1 and actors.lap or (k==2 and actors.medals or actors.exchange)
	for i=1,22 do
		local performer<const> = match.players[i]
		performer.film_task=coroutine.wrap(body);performer.film_wake=17
		performer.scene_step=0;performer.scene_frac=0;performer.film_model=0;performer.film_prop=0;performer.film_shirt=0;performer.film_ready=false
		performer.draw_z=0;performer.layer2=0;performer.layer3=0
	end
end

-- 27220/272f8: D6 contains four independent F3 blend nibbles.
-- The action branches *into* 2730a with its current D6/D7; only the
-- timeout replaces them. 25db2 runs one tick after the terminator.
local mixer<const> = function(f,action)
	local tick<const> = f.age-f.start
	if tick<1 then return end
	if tick==0x1374+0x21c+1 then
		f.exiting=true;f.divider=1;f.mixer=0x7f07;return
	end
	if action&48~=0 then f.exiting=true end
	if not f.exiting and not f.fade_request then return end
	f.divider=f.divider-1
	if f.divider~=0 then return end
	f.divider=8
	local d=f.mixer
	if not f.exiting then
		d=d+0x100
		if d&0xf00==0 then
			f.dark=true;f.fade_request=false;d=d-0x100
		end
	else
		d=(d+0x1101)&65535
		if d&15==0 then d=d-1 end
		if d&0xf00==0 then d=d-0x100 end
		if d&0xf000==0 then f.retired=true;return end
	end
	f.mixer=d&65535;return
end

local step<const> = function(match,f,action)
	if f.retired then return true end -- 25db2 resumes after the mixer task
	local age<const> = f.age
	-- The match controller runs before task 8; the camera and both
	-- elevens run after it. The two sources of the medal exit race in
	-- the original: both can set 286c, not just the camera.
	if age==f.start+(f.ending==1 and 30 or 0) then
		f.go=true
		if f.ending~=3 then f.waiting=11 end
	end
	if f.go and f.ending~=3 and f.waiting==0 and not f.assembled then
		f.assembled=true
		if f.ending==1 then f.posing=11
		else f.marshal.film_task=coroutine.wrap(actors.presenter);f.marshal.film_wake=age end
	end
	if f.ending==2 and f.posing~=0 and not f.fade_due then f.fade_due=age+50 end
	if f.fade_due==age then f.fade_request=true end
	local dark<const> = f.dark
	mixer(f,action)
	if f.dark or f.retired then
		if not dark then
			match.state_machines:dispatch('end_film')
			f.marshal.film_task=nil
			for i=1,22 do match.players[i].film_task=nil end
		end
		return false
	end
	if age==f.opening_turn then
		match.state_machines:dispatch(opening[f.ending])
	elseif f.camera.current_id~='idle' then
		f.camera:update()
	end
	if age<17 then return false end
	camera.follow(match);camera.latch(match.tracking)
	local p<const> = f.marshal
	if p.film_task and age==p.film_wake then
		local delay<const> = p.film_task(match,f,p);p.film_wake=age+(delay or 1)
	end
	for team=0,1 do
		local base<const> = (match.cup.side~team)*11
		for i=1,11 do
			local performer<const> = match.players[base+i]
			if performer.film_task and age==performer.film_wake then
				local delay<const> = performer.film_task(match,f,performer);performer.film_wake=age+(delay or 1)
			end
		end
	end
	return false
end
return {begin=begin,step=step}
