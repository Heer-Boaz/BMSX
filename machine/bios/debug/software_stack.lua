-- Installed function recipes describe fixed windows. Indirect calls instead
-- leave their link and parent basis in the incoming register header.
local abi<const> = require('bmsx/blua32')
local cart_select<const>: *word = 0x08010420
local stack<const> = {}
local retained
local owner

local locate<const> = function(pc, bank)
	local rom_base = 0
	if pc >= 0x01000000 then
		if bank == -1 or (*cart_select & 1) ~= bank then return nil end
		rom_base = 0x10000000
	end
	local rom<const>: *u32 = rom_base
	if rom[15] == 0 then return nil end
	local base<const> = rom_base + rom[15]
	local directory<const>: *u32 = base
	local index<const>: *u32 = base + directory[19]
	local first, last = 0, directory[8]
	while first < last do
		local mid<const> = (first + last) >> 1
		local record<const>: *u32 = base + index[mid]
		if record[1] <= pc then first = mid + 1 else last = mid end
	end
	if first == 0 then return nil end
	local record<const>: *u32 = base + index[first - 1]
	local proto<const>: *launch_function_record = record[0]
	if pc >= record[1] + proto.code_bytes then return nil end
	return record[0], (pc - record[1]) >> 2, record[4] ~= 0 and base + record[4] or 0, rom_base
end

function stack.park(thread_address)
	retained = nil
	local self<const>: *value = thread_address + offsetof(new_thread_record.self_word)
	owner = *self
end

function stack.count()
	if retained ~= nil then return #retained end
	local thread<const>: *new_thread_record = blua32.payload(owner)
	retained = {}
	local words<const>: *u32 = thread.stack_block
	local basis, pc = thread.saved_basis, thread.saved_pc
	local bank<const> = thread.saved_domain
	local visited<const> = {}
	while basis < thread.stack_capacity do
		local fn<const>, word<const>, recipe<const>, rom<const> = locate(pc, bank)
		if fn == nil then break end
		local link, fixed = abi.call_link, false
		if recipe ~= 0 then
			local r<const>: *u32 = recipe
			fixed = r[0] ~= 0
			local i = 3
			for move = 1, r[1] do
				if fixed and r[i] <= word then link = r[i + 1] end
				i = i + 2
			end
			if #retained == 0 then
				for call = 1, r[2] do
					if r[i] <= word and word < r[i + 1] then basis = basis - r[i + 3]; break end
					i = i + 4
				end
			end
		end
		if visited[pc] == basis then break end
		visited[pc] = basis
		retained[#retained + 1] = { fn = fn, pc = pc, basis = basis, rom = rom }
		if basis + link >= thread.stack_capacity then break end
		local continuation<const> = words[basis + link]
		if continuation < 4 then break end
		pc = continuation - 4
		if fixed then
			local caller<const>, at<const>, desc<const> = locate(pc, bank)
			if caller == nil or desc == 0 then break end
			local r<const>: *u32 = desc
			local i = 3 + 2 * r[1]
			local delta
			for call = 1, r[2] do
				if r[i + 2] == at + 1 then delta = r[i + 3]; break end
				i = i + 4
			end
			if delta == nil or delta > basis then break end
			basis = basis - delta
		else
			local caller_slot<const> = basis + abi.call_caller_function
			if caller_slot >= thread.stack_capacity then break end
			local caller<const> = locate(pc, bank)
			if caller == nil or words[caller_slot] ~= caller then break end
			local delta<const> = words[basis + abi.call_frame_delta]
			if delta == 0 or delta > basis then break end
			basis = basis - delta
		end
	end
	return #retained
end

function stack.frame(index)
	if owner == nil then return nil end
	local count<const> = stack.count()
	return retained[count - index], owner
end

function stack.release()
	retained, owner = nil, nil
end

return stack
