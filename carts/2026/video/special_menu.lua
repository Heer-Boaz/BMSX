local rom<const> = require('bmsx/assets')
local panel<const> = require('video/illustrations').panel
local digits<const> = require('content/selection').credits
local cost<const> = require('rules/special_menu').cost
-- 2DE0E uses the same 162F sprite series for the balance and row prices.
local price<const> = {[0]=rom.image_order_price_0_addr,rom.image_order_price_1_addr,rom.image_order_price_2_addr,
	rom.image_order_price_3_addr,rom.image_order_price_4_addr,rom.image_order_price_5_addr,rom.image_order_price_6_addr,
	rom.image_order_price_7_addr,rom.image_order_price_8_addr,rom.image_order_price_9_addr}
local cursor<const> = {[0]=rom.image_order_cursor_0_addr,rom.image_order_cursor_1_addr}
local seat<const> = {[0]=rom.image_order_seat_0_addr,rom.image_order_seat_1_addr}
local header<const> = {[0]=rom.image_order_header_0_addr,rom.image_order_header_1_addr,rom.image_order_header_2_addr}
local active<const> = {[0]=rom.image_order_active_0_addr,rom.image_order_active_1_addr,rom.image_order_active_2_addr,
	rom.image_order_active_3_addr,rom.image_order_active_4_addr,rom.image_order_active_5_addr,rom.image_order_active_6_addr}

local draw<const> = function(match,batch,tick)
	local timer<const> = match.order_time
	local strip<const> = match.order_strip
	-- 2D752 / 2D888: the shot hides active orders and digits, not labels.
	local cutaway<const> = match:has_tag('shot_cutaway')
	if timer>0 then
		local seconds<const> = (timer+59)//60
		panel(batch,rom.image_order_time_addr,144,64,32,8,0)
		if seconds>=10 then panel(batch,digits[seconds//10],152,72,8,8,0) end
		panel(batch,digits[seconds%10],160,72,8,8,0)
	elseif match.order_prompt then
		panel(batch,rom.image_order_prompt_addr,104,64,120,8,0)
	end
	for port=0,1 do
		local pad<const>,station<const> = match.cup.pads[port],match.stations[port]
		if pad.actor then
			if strip and pad.order and not cutaway then
				local x<const> = port*224
				panel(batch,active[pad.order],x+8,208,80,16,0)
				if pad.duration>0 then
					local seconds<const> = pad.duration//60
					if seconds>=10 then panel(batch,digits[seconds//10],x+56,208,8,8,0) end
					panel(batch,digits[seconds%10],x+64,208,8,8,0)
				end
			elseif strip then
				local x<const> = port*192
				if match.order_label_tick<60 then
					panel(batch,rom.image_order_buy_addr,x+32,208,48,16,0)
				else
					panel(batch,seat[port],x+16,208,16,16,0)
					panel(batch,rom.image_order_units_addr,x+48,208,32,16,0)
				end
				if not cutaway then
					local units<const> = math.min(99,pad.points)
					if units>=10 then panel(batch,price[units//10],x+72,208,16,16,0) end
					panel(batch,price[units%10],x+80,208,16,16,0)
				end
			end
			if station:has_tag('choosing_order') then
				local side<const> = pad.side*224
				local both<const> = match.stations[1-port]:has_tag('choosing_order') and match.cup.pads[1-port].side==pad.side
				if not both or port==0 then
					-- 2DBD0 indexes the header by team membership, not open cursors.
					panel(batch,header[match.teams[pad.side].count==2 and 2 or port],side,64,96,16,0)
					panel(batch,rom.image_order_board_addr,side,80,96,128,0)
					for i=0,6 do panel(batch,price[cost[i]],side+72,80+16*i,16,16,0) end
				end
				panel(batch,tick&1==0 and cursor[port] or rom.image_order_cursor_4_addr,side,80+16*station.choice,96,16,0)
			end
		end
	end
end

return {draw=draw}
