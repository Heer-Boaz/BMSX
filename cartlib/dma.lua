local dma<const> = {}
local irq<const> = require('cartlib/irq')
local irq_source<const> = require('cartlib/irq/source')

local dma0_read_addr<const>: *word = 0x0800000c
local dma0_write_addr<const>: *word = 0x08000010
local dma0_transfer_count<const>: *word = 0x08000014
local dma0_control<const>: *word = 0x08000018
local dma0_status<const>: *word = 0x0800001c
local dma0_trigger<const>: *word = 0x08000020
local dma1_transfer_count<const>: *word = 0x080103ec
local dma1_control<const>: *word = 0x080103f0
local dma1_status<const>: *word = 0x080103f4
local dma1_trigger<const>: *word = 0x080103f8
local route_copy<const> = 0x00000000
local route_to_gpu<const> = 0x00000001
local route_to_apu<const> = 0x00000006
local route_from_apu<const> = 0x00000007
local route_to_imgdec<const> = 0x00000003
local route_imgdec_to_gpu<const> = 0x00000005
local trigger_start<const> = 0x00000001
local status_busy<const> = 0x00000001

-- The words that GP0 still has to get from dma.stream_to_gp0. Once a stream runs, only the program moves its end
-- and only the interrupt after a transfer moves its start, so that neither can miss the other.
local stream_start, stream_stop = 0, 0

local send_to_gp0<const> = function(source, word_count)
	*dma0_read_addr = source
	*dma0_transfer_count = word_count
	*dma0_control = route_to_gpu
	*dma0_trigger = trigger_start
end

local continue_stream<const> = function()
	local source<const>, stop<const> = stream_start, stream_stop
	if source == stop then return end
	stream_start = stop
	send_to_gp0(source, (stop - source) >> 2)
end

local init_dma_irq<const> = function()
	irq.register(irq_source.dma0_done, continue_stream)
	irq.register(irq_source.dma1_done, function() end)
end
init_dma_irq()

-- The controller ignores a start while the channel is busy. So all that start one here wait for it first, also for the
-- rest of a stream.
local wait0<const> = function()
	while (*dma0_status & status_busy) ~= 0 do
		await interrupt
	end
end

-- Waits until an image from IMGDEC is in VRAM.
function dma.wait_image()
	while (*dma1_status & status_busy) ~= 0 do
		await interrupt
	end
end

-- Waits until nothing is on its way any more. Only needed when a program changes the words that it sent, uses the
-- result, or writes to GP0 itself.
function dma.wait()
	while ((*dma0_status | *dma1_status) & status_busy) ~= 0 do
		await interrupt
	end
end

function dma.copy_to_gp0(source, word_count)
	dma.wait()
	send_to_gp0(source, word_count)
end

-- Sends the words from `source` up to `stop` and does not wait for them. When they follow on the words of the call
-- before, those can still be on their way: the interrupt at their end sends the new ones. Leave the words as they are
-- until dma.wait returns.
function dma.stream_to_gp0(source, stop)
	-- An image can still come in from IMGDEC.
	while (*dma1_status & status_busy) ~= 0 do
		await interrupt
	end
	if source ~= stream_stop then
		while (*dma0_status & status_busy) ~= 0 do
			await interrupt
		end
	end
	stream_stop = stop
	if (*dma0_status & status_busy) == 0 then
		stream_start = stop
		if source ~= stop then send_to_gp0(source, (stop - source) >> 2) end
	end
end

function dma.copy_ram_words(source, target, word_count)
	wait0()
	*dma0_read_addr = source
	*dma0_write_addr = target
	*dma0_transfer_count = word_count
	*dma0_control = route_copy
	*dma0_trigger = trigger_start
end

function dma.copy_to_apu(source, word_count)
	wait0()
	*dma0_read_addr = source
	*dma0_transfer_count = word_count
	*dma0_control = route_to_apu
	*dma0_trigger = trigger_start
end

function dma.copy_from_apu(target, word_count)
	wait0()
	*dma0_write_addr = target
	*dma0_transfer_count = word_count
	*dma0_control = route_from_apu
	*dma0_trigger = trigger_start
end

function dma.copy_to_imgdec(source, word_count)
	wait0()
	*dma0_read_addr = source
	*dma0_transfer_count = word_count
	*dma0_control = route_to_imgdec
	*dma0_trigger = trigger_start
end

function dma.copy_from_imgdec_to_gp0(word_count)
	dma.wait_image()
	*dma1_transfer_count = word_count
	*dma1_control = route_imgdec_to_gpu
	*dma1_trigger = trigger_start
end

return dma
