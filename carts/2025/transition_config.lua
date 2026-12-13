-- Transition/overgang timing is authored as a ROM data asset and read back via
-- the build/link `bmsx/assets` symbols: the addresses inline to constants at this
-- use site and `bin.decode` reads the packed bytes (no PICO-style runtime lookup).
local bin<const> = require('cartlib/bin')
local assets<const> = require('bmsx/assets')
return bin.decode(assets.data_transition_config_addr, 'transition_config')
