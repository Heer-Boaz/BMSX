local interrupts<const> = require('kernel/interrupts')

local dma_transfer<const> = {}
local dma0_read_addr<const>: *word = 0x0800000c
local dma0_write_addr<const>: *word = 0x08000010
local dma0_transfer_count<const>: *word = 0x08000014
local dma0_control<const>: *word = 0x08000018
local dma0_trigger<const>: *word = 0x08000020
local route_to_gpu<const> = 0x00000001
local route_from_apu<const> = 0x00000007
local trigger_start<const> = 0x00000001
local irq_dma_done<const> = 0x0001

bss bios_dma_completion_sequence: word

interrupts.on(irq_dma_done, function()
	*bios_dma_completion_sequence = *bios_dma_completion_sequence + 1
end)

local wait_for_completion<const> = function(sequence)
	while *bios_dma_completion_sequence == sequence do
		await interrupt
	end
end

function dma_transfer.copy_to_gp0(source, word_count)
	local sequence<const> = *bios_dma_completion_sequence
	*dma0_read_addr = source
	*dma0_transfer_count = word_count
	*dma0_control = route_to_gpu
	*dma0_trigger = trigger_start
	wait_for_completion(sequence)
end

function dma_transfer.copy_from_apu(target, word_count)
	local sequence<const> = *bios_dma_completion_sequence
	*dma0_write_addr = target
	*dma0_transfer_count = word_count
	*dma0_control = route_from_apu
	*dma0_trigger = trigger_start
	wait_for_completion(sequence)
end

return dma_transfer
