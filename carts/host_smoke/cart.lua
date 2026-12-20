module<entry>

-- The host smoke picture: blue, red while the A key is held.
-- tests/platform/browser_player.test.ts looks at it and presses A.
local irq_ack<const>: *word = 0x08000004
local irq_mask<const>: *word = 0x08000008
local control<const>: *word = 0x08000064
local status<const>: *word = 0x08000068
local keys<const>: *word = 0x0800006c
local gp0<const>: *word = 0x0801023c
local gp1<const>: *word = 0x08010240
local pmode<const>: *word = 0x08010354
local framebuffer<const>: *word = 0x0801035c
local source<const>: *word = 0x08010360
local display_origin<const>: *word = 0x08010364
local display_extent<const>: *word = 0x08010368
local pcrtc_csr<const>: *word = 0x080103d4

function irq(flags)
	*irq_ack = flags & 0x00000004
end

*irq_mask = 0
*pcrtc_csr = 0x00000200
*pmode = 0
*framebuffer = 0x000fa000
*source = 0
*display_origin = 0x01800000
*display_extent = 0x000bf3ff
*gp1 = 0x09000000
*pmode = 0x0000ff21
*irq_ack = 0x00000004
*irq_mask = 0x00000004

while true do
	local before<const> = *status
	*control = 1
	while *status == before do
		await interrupt
	end
	-- HID usage 04H (A) is bit 4 of keyboard word 0.
	if (keys[0] & 0x00000010) ~= 0 then
		*gp0 = 0x020000ff
	else
		*gp0 = 0x02ff0000
	end
	*gp0 = 0
	*gp0 = 256 | (192 << 16)
end
