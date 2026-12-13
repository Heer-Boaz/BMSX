local rom<const> = require('bmsx/assets')
local object_3d<const> = require('cartlib/world/object_3d')
local prefab<const> = require('cartlib/world/prefab')
local scenes<const> = require('cartlib/world/scene_library')
local model<const> = require('cartlib/component/static_model_component')
local camera<const> = require('cartlib/component/model_renderer_component')

prefab.define({ def_id = 'model_pass.group', class = object_3d })
prefab.define({ def_id = 'model_pass.mesh', class = object_3d,
	components = { model.factory({ model_id = rom.model_fixture_addr }) } })
prefab.define({ def_id = 'model_pass.camera', class = object_3d,
	components = { camera.new } })

scenes.register('model_pass.fixture', {
	name = 'Static models', launchable = true,
	objects = {
		{ member_id = 'assembly', definition_id = 'model_pass.group' },
		{
			member_id = 'left', definition_id = 'model_pass.mesh', parent = 'assembly',
			x = -1.4,
			rotation_x = 0, rotation_y = 0.5, rotation_z = 0, rotation_w = 0.8660254037844386,
		},
		{
			member_id = 'right', definition_id = 'model_pass.mesh', parent = 'assembly',
			x = 1.4,
			rotation_x = 0, rotation_y = -0.5, rotation_z = 0, rotation_w = 0.8660254037844386,
			scale_x = -1,
		},
		{ member_id = 'camera', definition_id = 'model_pass.camera', z = 5 },
	},
})
