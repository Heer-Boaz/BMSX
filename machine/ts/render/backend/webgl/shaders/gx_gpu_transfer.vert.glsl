#version 300 es
precision highp float;
precision highp int;

uniform uvec4 u_transfer[8];
const int corners[6] = int[6](0, 1, 2, 2, 1, 3);

void main() {
	uvec4 bounds = u_transfer[2 + gl_InstanceID];
	int corner = corners[gl_VertexID];
	vec2 position = vec2((corner & 1) != 0 ? bounds.z : bounds.x, (corner & 2) != 0 ? bounds.w : bounds.y);
	gl_Position = vec4(position * (2.0 / vec2(GX_GPU_VRAM_X_ADDRESS_PERIOD, GX_GPU_VRAM_Y_ADDRESS_PERIOD)) - 1.0, 0.0, 1.0);
}
