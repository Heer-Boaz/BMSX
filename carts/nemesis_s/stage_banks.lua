module<const>
local assets<const> = require('bmsx/assets')
rodata banks: word[] = {
	assets.image_achtergrond_bank_0_addr,
	assets.image_achtergrond_bank_1_addr,
	assets.image_achtergrond_bank_2_addr,
}
return { banks = banks }
