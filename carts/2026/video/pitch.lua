local sprites<const> = require('video/pitch_sprites')
local replay<const> = require('video/replay_buffer')
local atlas<const> = require('cartlib/gx/atlas')
local gp0<const> = require('cartlib/gx/gp0')
local list<const> = require('cartlib/gx/command_list')
local gpu<const> = require('cartlib/gx/gpu')
local title<const> = require('video/title')
local result_screen<const> = require('video/full_time')
local card<const> = require('video/result_card')
local film<const> = require('video/ending_film')
local credits_scene<const> = require('video/staff_roll')
local shootout<const> = require('video/penalties')
local scoreboard<const> = require('video/scoreboard')
local stadium<const> = require('video/stadium')
local goal_mesh<const> = require('video/stadium_planes').goal_mesh
local art<const> = require('video/indexed')
local special<const> = require('video/special_shot')

local field<const> = require('video/field')
local bound_match,bound_revision

-- Task 34 adds up to 228 to every channel, including FIX
-- and the HUD. Unlike the team selection fade, highlights saturate at 255.
local whiteout<const> = function(batch,level)
	if batch.word_count+4>batch.word_capacity then list.submit(batch) end
	batch:mode(gp0.draw_mode_blend_add)
	batch:semitransparent_rect(0,0,320,224,(level*228//8)*0x010101)
end

-- The World owns the page clear, command storage, fence and flip. Only
-- the inner 224 lines accept field and cabinet graphics.
local draw<const> = function(component,batch)
	local game<const> = component.owner.current
	gpu.draw_target(gp0.pair16(batch.target_x,batch.target_y+8),320|(224<<16))
	if game==component.owner then
		if bound_match then
			field.release()
			film.release();credits_scene.release()
			bound_match=nil
		end
		art.lighting(128);title.draw(batch,game);return
	end
	-- The cabinet atlases do not share graphics with the match.
	if not bound_match then atlas.release_cached() end
	if bound_match~=game.id or bound_revision~=game.roster_revision then
		art.bind_teams(game);bound_match=game.id;bound_revision=game.roster_revision
	end
	if game.replay.show then replay.draw(game,batch);return end
	art.cycle(game.chroma)
	local f<const> = game.result
	local scene<const> = f and f.director.current_id
	local g<const> = game.special
	-- e6aa: dim the frozen pitch one eighth every three turns after
	-- the referee appears. The referee and watch stay at full light.
	local level<const> = f and f.portrait>=0 and 128-16*math.min(3,(f.age-32)//3) or 128
	local light<const> = g and g.light or level
	art.lighting(light)
	local hud_tint<const> = level==128 and 0xffffffff or 0xff000000|(level*0x020202)
	if scene=='game_over' or scene=='attract' then
		film.release();credits_scene.release();art.lighting(128)
		result_screen.stadium(batch,game.score);return
	end
	if scene=='credits_roll' then
		if f.age<18 then
			batch:rect(0,0,320,224,(f.age==1 or f.age==2) and 0xffffffff or 0xffe4e4e4)
		elseif f.field_light>0 then
			local level<const> = f.field_light<<4
			art.lighting(level)
			field.draw(game,batch,false)
			film.draw(batch,game,f,level)
			if game.whiteout>0 then whiteout(batch,game.whiteout) end
		end
		if f.credit_light>0 then credits_scene.draw(batch,game,f) end
		return
	end
	if scene=='qualified' and f.reveal==224 or scene=='opponent_select' or scene=='champion' then
		card.draw(batch,game);return
	end
	if game.shootout then
		field.draw(game,batch,true);shootout.draw(batch,game,hud_tint);scoreboard.draw(batch,game,hud_tint)
		if f then result_screen.on_pitch(batch,f) end
		if game.whiteout>0 then whiteout(batch,game.whiteout) end
		return
	end
	if g and g.light==0 then
		art.lighting(128);special.draw(batch,g);scoreboard.draw(batch,game);return
	end
	field.draw(game,batch,false)
	if game.tick<0 then
		scoreboard.draw(batch,game);return
	end
	local piet<const> = game.piet
	local variant
	if game.replay.live then
		variant = replay.draw_poses(batch,game.replay.last)
	else
		variant = sprites.compose(game,batch,art.draw)
	end
	goal_mesh(batch,variant,stadium.posts)
	-- da12 uses the pitch side, the permanent member bit and the
	-- physical port. A change of possession does not swap 1P and 2P.
	if not piet.player and not game:has_tag('await_kickoff') and (not g or g.hud) then
		for port=0,1 do
			local pad<const> = game.cup.pads[port]
			if pad.actor then
				if pad.marker_graphic then
					local size<const> = pad.marker_flying and 128 or 256
					art.draw(batch,pad.marker_graphic,0,
						160-pad.marker_x//65536,240-pad.marker_y//65536-pad.marker_lift,size,size)
				end
				if pad.show_captain then art.draw(batch,0x11f5+port,0,160-pad.captain_x,240-pad.captain_y,256,256) end
			end
		end
	end
	if g then art.lighting(128);special.draw(batch,g) end
	scoreboard.draw(batch,game,hud_tint)
	if f then
		if scene=='qualified' then card.draw(batch,game)
		else result_screen.on_pitch(batch,f) end
	end
	if game.whiteout>0 then whiteout(batch,game.whiteout) end
	if game:has_tag('replay') then replay.wipe(game,batch) end
end
return {init=art.init,draw=draw}
