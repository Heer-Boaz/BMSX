local actioneffect_component<const> = require('cartlib/actioneffects/actioneffect_component')

-- Existing grants keep their definition until revoked.
return { register_effect = actioneffect_component.set_definition }
