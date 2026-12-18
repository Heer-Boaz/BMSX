module<const>
local assets<const> = require('cart_assets')
rodata banks: word[] = {
	assets.image_achtergrond_bank_0,
	assets.image_achtergrond_bank_1,
	assets.image_achtergrond_bank_2,
}
return { banks = banks }
