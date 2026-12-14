local theme<const> = require('theme')
local round_number<const> = math.round
local smoothstep<const> = require('cartlib/easing').smoothstep
local pingpong01<const> = require('cartlib/easing').pingpong01
local ease_in_out_quad<const> = require('cartlib/easing').ease_in_out_quad
local arc01<const> = require('cartlib/easing').arc01
local ease_out_quad<const> = require('cartlib/easing').ease_out_quad
local ease_in_quad<const> = require('cartlib/easing').ease_in_quad
local ease_out_back<const> = require('cartlib/easing').ease_out_back
local color<const> = require('cartlib/color')
local timeline<const> = require('cartlib/timeline/timeline')
local sin<const> = math.sin
local pi<const> = math.pi
local combat_focus_zoom_frames<const> = 12
local combat_focus_vanish_frames<const> = 18
local combat_focus_zoom_scale<const> = 1.22
local combat_focus_vanish_scale_x<const> = 2.0
local combat_focus_vanish_scale_y<const> = 0.08
local combat_focus_zoom_arc_x<const> = 10
local combat_focus_zoom_arc_y<const> = -6
local combat_focus_vanish_arc_x<const> = -6
local combat_focus_vanish_arc_y<const> = 0
local combat_focus_vanish_lift<const> = 6
local combat_portrait_in_frames<const> = 18
local combat_portrait_settle_frames<const> = 12
local combat_all_out_frame_count<const> = 60
local combat_victory_frames<const> = 50
local shake_hash<const> = require('combat_shake').hash
local shake_signed<const> = require('combat_shake').signed

local finale<const> = {}

local ramp_in_frames<const> = 10
local ramp_out_frames<const> = 18
local ramp_out_start<const> = combat_all_out_frame_count - ramp_out_frames

local swing_period_frames<const> = 10
local swing_amp_x<const> = 28
local swing_amp_y<const> = 10

local jitter_amp_x<const> = 10
local jitter_amp_y<const> = 7
local micro_jitter_amp_x<const> = 4
local micro_jitter_amp_y<const> = 3

local hit_segment_len<const> = 7
local hit_len<const> = 3
local hit_amp_x<const> = 36
local hit_amp_y<const> = 20
local hit_window<const> = hit_segment_len - hit_len + 1

local boom_frames<const> = 10
local boom_amp_x<const> = 44
local boom_amp_y<const> = 28

local all_out_shake<const> = function(frame_index)
	if frame_index >= (combat_all_out_frame_count - 1) then
		return 0, 0
	end

	local intensity = 1
	if frame_index < ramp_in_frames then
		local u<const> = frame_index / (ramp_in_frames - 1)
		intensity = smoothstep(u)
	elseif frame_index >= ramp_out_start then
		local u<const> = (combat_all_out_frame_count - 1 - frame_index) / (ramp_out_frames - 1)
		intensity = smoothstep(u)
	end

	local swing_u<const> = (frame_index / swing_period_frames) + 0.15
	local swing = pingpong01(swing_u)
	swing = (ease_in_out_quad(swing) - 0.5) * 2

	local bob_u<const> = (frame_index / (swing_period_frames * 0.75)) + 0.37
	local bob<const> = (smoothstep(pingpong01(bob_u)) - 0.5) * 2

	local dx = (swing * swing_amp_x)
	local dy = (bob * swing_amp_y)

	dx = dx + (shake_signed(1000 + frame_index * 31 + 7) * jitter_amp_x)
	dy = dy + (shake_signed(2000 + frame_index * 47 + 13) * jitter_amp_y)
	dx = dx + (shake_signed(3000 + frame_index * 97 + 3) * micro_jitter_amp_x)
	dy = dy + (shake_signed(4000 + frame_index * 89 + 9) * micro_jitter_amp_y)

	local segment_index<const> = frame_index // hit_segment_len
	local segment_start<const> = segment_index * hit_segment_len
	local accent_at<const> = segment_start + (shake_hash(segment_index * 73 + 11) % hit_window)
	if frame_index >= accent_at and frame_index < (accent_at + hit_len) then
		local u<const> = (frame_index - accent_at) / (hit_len - 1)
		local hit_u<const> = arc01(u)
		local strength<const> = 0.7 + (((shake_hash(segment_index * 53 + 7) & 0xff) / 0xff) * 0.7)
		dx = dx + (shake_signed(segment_index * 199 + frame_index * 17 + 5) * hit_amp_x * hit_u * strength)
		dy = dy + (shake_signed(segment_index * 211 + frame_index * 19 + 9) * hit_amp_y * hit_u * strength)
	end

	if frame_index < boom_frames then
		local u<const> = frame_index / (boom_frames - 1)
		local boom<const> = 1 - smoothstep(u)
		dx = dx + (shake_signed(5000 + frame_index * 19 + 1) * boom_amp_x * boom)
		dy = dy + (shake_signed(6000 + frame_index * 23 + 5) * boom_amp_y * boom)
	end

	return round_number(dx * intensity), round_number(dy * intensity)
end

function finale.prepare(actor)
	actor.zoom_target_x = (theme.width - actor.monster_width * combat_focus_zoom_scale) / 2
	actor.zoom_target_y = (theme.height - actor.monster_height * combat_focus_zoom_scale) / 2
	actor.vanish_bottom_y = actor.zoom_target_y + actor.monster_height * combat_focus_zoom_scale
end

local apply_combat_focus_frames<const> = function(actor, frame_index)
	local target<const> = actor.monster

	local base_x<const> = actor.monster_base_x
	local base_y<const> = actor.monster_base_y
	local monster_width<const> = actor.monster_width
	local monster_height<const> = actor.monster_height

	local zoom_target_x<const> = actor.zoom_target_x
	local zoom_target_y<const> = actor.zoom_target_y

	local vanish_center_x<const> = theme.width / 2
	local vanish_bottom_y<const> = actor.vanish_bottom_y

	if frame_index < combat_focus_zoom_frames then
		local i<const> = frame_index
		local u<const> = i / (combat_focus_zoom_frames - 1)
		local eased<const> = smoothstep(u)
		local turn<const> = arc01(u)
		local s<const> = 1 + ((combat_focus_zoom_scale - 1) * eased)
		local x<const> = base_x + (zoom_target_x - base_x) * eased + (combat_focus_zoom_arc_x * turn)
		local y<const> = base_y + (zoom_target_y - base_y) * eased + (combat_focus_zoom_arc_y * turn)

		target:set_presentation_affine(s, 0, 0, s, x - target.attachment_ox, y - target.attachment_oy)

		target.owner.visible = true

		target.color = theme.white
		return
	end

	local i<const> = frame_index - (combat_focus_zoom_frames)
	local u<const> = i / (combat_focus_vanish_frames - 1)
	local eased<const> = smoothstep(u)
	local melt<const> = ease_out_quad(eased)
	local turn<const> = arc01(u)
	local sx<const> = combat_focus_zoom_scale + ((combat_focus_vanish_scale_x - combat_focus_zoom_scale) * melt)
	local sy<const> = combat_focus_zoom_scale + ((combat_focus_vanish_scale_y - combat_focus_zoom_scale) * melt)
	local center_x<const> = vanish_center_x + (combat_focus_vanish_arc_x * turn)
	local bottom_y<const> = vanish_bottom_y + (combat_focus_vanish_lift * melt) + (combat_focus_vanish_arc_y * turn)
	local x<const> = center_x - (monster_width * sx) / 2
	local y<const> = bottom_y - (monster_height * sy)
	local level<const> = round_number((1 - ease_in_quad(u)) * 255)

	target:set_presentation_affine(sx, 0, 0, sy, x - target.attachment_ox, y - target.attachment_oy)

	target.owner.visible = level > 0

	target.color = color.mix_rgb_with_alpha(theme.black, theme.white, level, 1)

end

-- Pull back from Maya's close-up into the centered pose that leads into results.
local apply_combat_victory_frames<const> = function(actor, frame_index)
	local target<const> = actor.maya_b
	local u<const> = frame_index / (combat_victory_frames - 1)
	local scale<const> = 1 + 0.25 * (1 - ease_out_quad(u))
	local x<const> = (theme.width - actor.maya_b_width * scale) / 2
	local y<const> = (theme.height - actor.maya_b_height * scale) / 2
	target:set_presentation_affine(scale, 0, 0, scale, x - target.attachment_ox, y - target.attachment_oy)
end

function finale.show_portrait(stage)
	local portrait<const> = stage.all_out_portrait
	portrait.owner.visible = true
	stage.portrait_start_x = -portrait:source_width() * 0.6
	stage.portrait_y = portrait.attachment_oy - portrait:source_height()
end

local apply_all_out_prompt_portrait<const> = function(self, frame)
	local portrait<const> = self.all_out_portrait
	local x, y, scale
	if frame < combat_portrait_in_frames then
		local eased<const> = smoothstep(frame / (combat_portrait_in_frames - 1))
		x = self.portrait_start_x + (portrait.attachment_ox - self.portrait_start_x) * eased
		y = self.portrait_y + 20 - 20 * eased
		scale = 0.9 + (1.08 - 0.9) * eased
	else
		local u<const> = (frame - combat_portrait_in_frames) / (combat_portrait_settle_frames - 1)
		scale = 1.08 + (1 - 1.08) * smoothstep(u)
		x = portrait.attachment_ox
		y = self.portrait_y + sin(u * pi) * 6
	end
	portrait:set_presentation_affine(scale, 0, 0, scale, x - portrait.attachment_ox, y - portrait.attachment_oy)
end

local apply_burst<const> = function(target, frame)
	local dx<const>, dy<const> = all_out_shake(frame)
	local scale
	local remaining<const> = combat_all_out_frame_count - frame
	if frame < 8 then
		scale = 0.3 + 0.7*ease_out_back(frame/8)
	elseif remaining <= 8 then
		scale = 0.2 + 0.8*smoothstep((remaining-1)/7)
	else
		scale = 1 + 0.10*sin((frame-8)*pi/4)
	end
	local cloud<const> = target.all_out
	cloud:set_presentation_affine(scale,0,0,scale,dx+160*(1-scale),dy+120*(1-scale))
	local layer<const> = target.effects
	layer.frame = frame
	layer.remaining = remaining
	layer.x = 160+dx
	layer.y = 120+dy
end

finale.focus = {
	phase = 'presentation',
	frames = timeline.range(combat_focus_zoom_frames + combat_focus_vanish_frames),
	apply = apply_combat_focus_frames,
}
finale.victory = {
	phase = 'presentation',
	frames = timeline.range(combat_victory_frames),
	apply = apply_combat_victory_frames,
}
finale.all_out = {
	phase = 'presentation',
	frames = timeline.range(combat_all_out_frame_count),
	apply = apply_burst,
}
finale.all_out_prompt = {
	phase = 'presentation',
	frames = timeline.range(combat_portrait_in_frames + combat_portrait_settle_frames),
	apply = apply_all_out_prompt_portrait,
}

return finale
