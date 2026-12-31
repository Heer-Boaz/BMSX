module<entry>
-- A running cart for the monitor tests (tests/machine/monitor.test.ts): it prints
-- the global `resumed` once something has set it, so leaving the monitor shows.
local irq_ack<const>: *word = 0x08000004
local irq_mask<const>: *word = 0x08000008
local irq_vblank<const> = 0x0004
local apu<const>: *word = 0x08000120
local vblanks = 0
resumed = false

-- What the boot tune left in the voices: start a silent square wave on every voice with only the
-- words a plain sound needs, and return how far any voice is from full level and from its own pitch
-- a moment later, and the commands the APU counted as late and as dropped.
local measure_voices<const> = function()
	local start<const> = apu[56] + 128
	for voice = 0, 31 do
		local dest<const> = voice << 5
		apu[0] = start + voice
		apu[1] = dest apu[2] = 0x8c000000
		apu[1] = dest + 1 apu[2] = 1
		apu[1] = dest + 4 apu[2] = 1
		apu[1] = dest + 6 apu[2] = 0x10000
		apu[1] = dest + 13 apu[2] = 0x8000
	end
	apu[0] = start + 32
	apu[1] = 0x8000 apu[2] = -1
	while apu[56] - start < 48 do end
	local level, pitch = 0, 0
	for voice = 0, 31 do
		apu[17] = voice
		level = level | (apu[19] ~ 0x03800000)
		pitch = pitch | (apu[20] ~ 0x10000)
	end
	local late<const>, dropped<const> = apu[25], apu[26]
	apu[0] = apu[56] + 128
	apu[1] = 0x8003 apu[2] = -1
	return level, pitch, late, dropped
end
-- The APU stands still while the monitor is open, so the cart measures and the monitor shows.
boot_tune_left = string.format('LEVEL %08X PITCH %08X LATE %d DROPPED %d', measure_voices())

function irq(flags)
	*irq_ack = flags
	vblanks = vblanks + 1
end
*irq_mask = irq_vblank
print('MONITOR TEST RUNNING')

while true do
	repeat
		await interrupt
	until vblanks ~= 0
	vblanks = 0
	if resumed then
		print(resumed)
		resumed = false
	end
end
