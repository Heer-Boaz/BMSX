local bt_component<const> = require('cartlib/behaviour_tree/bt_component')
local bt_program<const> = require('cartlib/behaviour_tree/program')

local behaviour_tree_library<const> = {}

-- A registration selects the program for future components only.
function behaviour_tree_library.register(tree_id, definition)
	bt_component.install_program(bt_program.compile(tree_id, definition))
end

return behaviour_tree_library
