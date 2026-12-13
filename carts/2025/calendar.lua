local timing<const> = require('transition_config')
local layout<const> = require('pietsona_font').heading
local smoothstep<const> = require('cartlib/easing').smoothstep
local calendar<const> = {}

local weekdays<const> = { layout('MON'), layout('TUE'), layout('WED'), layout('THU') }
local days<const> = { layout('01'), layout('02'), layout('03'), layout('04') }
local periods<const> = {
	['MORNING'] = layout('MORNING'), ['AFTERNOON'] = layout('AFTERNOON'),
	['EVENING'] = layout('EVENING'), ['NIGHT'] = layout('NIGHT'),
}
local slate<const> = 0xff245894

-- The same badge travels from the center of the time card to the HUD.
local badge<const> = function(draw, slot, x, y)
	local period<const> = periods[slot.period]
	draw:quad(x-10,y, x+94,y, x-20,y+18, x+94,y+18, p3_ink_color)
	draw:quad(x-12,y, x+26,y, x-22,y+18, x+16,y+18, p3_cyan_color)
	draw:rect(x+19,y+16,x+94,y+18,p3_gold_color)
	weekdays[slot.day]:draw(draw, x+2-weekdays[slot.day].width//2,y+5,p3_ink_color)
	period:draw(draw, x+56-period.width//2,y+4,p3_white_color)
end

local draw_week<const> = function(draw, card, frame)
	local day<const> = card.slot.day
	local previous<const> = card.previous and card.previous.day or day
	local advance<const> = smoothstep((frame-23)/22)
	local entry<const> = smoothstep(frame/15)
	local exit<const> = smoothstep((frame-58)/16)
	local y<const> = 118 + 145*(1-entry) + 145*exit
	-- The strip travels left while the cursor advances right. Keep all four
	-- school days on screen even when the first or last day is selected.
	local selected<const> = previous + (day-previous)*advance
	local left<const> = 85 + (2.5-selected)*20
	local cursor<const> = left + (selected-1)*50
	local highlighted<const> = math.round(selected)
	for i = 1, #days do
		local x<const> = left + (i-1)*50
		local active<const> = i == highlighted
		draw:rect(x-22,y,x+22,y+38,active and p3_blue_color or slate)
		draw:rect(x-22,y,x+22,y+15,active and p3_gold_color or p3_ink_color)
		weekdays[i]:draw(draw,x-weekdays[i].width//2,y+4,active and p3_ink_color or p3_white_color)
		days[i]:draw(draw,x-days[i].width//2,y+22,active and p3_white_color or p3_cyan_color)
	end
	draw:rect(cursor-22,y+38,cursor+22,y+41,p3_gold_color)
	draw:triangle(cursor-5,y-9,cursor+5,y-9,cursor,y-3,p3_gold_color)
end

local tick_x<const> = { 0,10,17,20,17,10,0,-10,-17,-20,-17,-10 }
local tick_y<const> = { -20,-17,-10,0,10,17,20,17,10,0,-10,-17 }
local draw_midnight<const> = function(draw, frame)
	local u<const> = smoothstep((frame-10)/30)
	local angle<const> = u*2*math.pi
	local y<const> = 135 + 130*(1-math.min(1,(frame-10)/6,(40-frame)/6))
	for i = 1, 12 do
		local x<const> = 160 + tick_x[i]
		local top<const> = y + tick_y[i]
		draw:rect(x-1,top-1,x+1,top+1,p3_cyan_color)
	end
	draw:line(160,y,160+17*math.sin(angle),y-17*math.cos(angle),p3_white_color)
	draw:line(160,y,160-6*(1-u),y-10,p3_gold_color)
	draw:rect(158,y-2,162,y+2,p3_gold_color)
end

function calendar.draw(card, draw)
	local frame<const> = card.frame
	local slot<const> = card.slot
	if frame == nil then
		badge(draw, slot, 226, 6)
		return
	end
	local dock<const> = card.dock
	if slot.day == nil then
		local label<const> = card.ending
		local x = 160 - label.width//2
		if frame < timing.transition_text_in_frames then
			x = x + 320*(1-smoothstep(frame/timing.transition_text_in_frames))
		elseif frame >= dock then
			x = x - 320*smoothstep((frame-dock)/timing.transition_text_out_frames)
		end
		draw:rect(x-8,87,x+label.width+8,104,p3_cyan_color)
		label:draw(draw,x,91,p3_ink_color)
		return
	end
	if card.new_day and frame < 74 then
		draw_week(draw,card,frame)
	elseif slot.period == 'NIGHT' and frame >= 10 and frame <= 40 then
		draw_midnight(draw,frame)
	end
	local previous<const> = card.previous
	if previous and frame < 16 then
		local leave<const> = smoothstep(frame/15)
		badge(draw,previous,226 - 346*leave,6 + 80*leave)
	end
	local start<const> = card.new_day and 38 or 12
	if frame < start then return end
	local arrival<const> = smoothstep((frame-start)/timing.transition_text_in_frames)
	local flight<const> = smoothstep((frame-dock)/timing.transition_text_out_frames)
	badge(draw,slot,122 + 230*(1-arrival) + 104*flight,87 - 81*flight)
end

return calendar
