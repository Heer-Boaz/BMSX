#ifdef GX_GPU_FRAMEBUFFER_FETCH_ARM
#extension GL_ARM_shader_framebuffer_fetch : require
#endif

#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
precision highp int;
#else
precision mediump float;
precision mediump int;
#endif

#include "gx_gpu_words.glsl"
#include "gx_gpu_destination.glsl"

varying vec2 v_lineStart;
varying vec2 v_lineEnd;
varying vec3 v_colorBase;
varying vec3 v_colorStep;

int absolute(int value) {
	return value < 0 ? -value : value;
}

void main() {
	ivec2 storageCoord = ivec2(gl_FragCoord.xy);
	ivec2 pixelCoord = gxLogicalCoord(storageCoord);
	ivec2 lineStart = ivec2(v_lineStart);
	ivec2 delta = ivec2(v_lineEnd) - lineStart;
	ivec2 absDelta = ivec2(absolute(delta.x), absolute(delta.y));
	int steps = absDelta.x > absDelta.y ? absDelta.x : absDelta.y;
	int stepIndex = 0;
	if (steps == 0) {
		if (pixelCoord.x != lineStart.x || pixelCoord.y != lineStart.y) {
			discard;
		}
	} else if (absDelta.x >= absDelta.y) {
		stepIndex = pixelCoord.x - lineStart.x;
		if (stepIndex < 0 || stepIndex > steps) {
			discard;
		}
		int yDistance = (2 * stepIndex * absDelta.y + steps) / (2 * steps);
		int expectedY = lineStart.y + (delta.y < 0 ? -yDistance : yDistance);
		if (pixelCoord.y != expectedY) {
			discard;
		}
	} else {
		stepIndex = delta.y < 0 ? lineStart.y - pixelCoord.y : pixelCoord.y - lineStart.y;
		if (stepIndex < 0 || stepIndex > steps) {
			discard;
		}
		int xDistance = (2 * stepIndex * delta.x + steps - 1) / (2 * steps);
		if (pixelCoord.x != lineStart.x + xDistance) {
			discard;
		}
	}
	ivec3 colorBase = ivec3(v_colorBase);
	ivec3 colorStep = ivec3(v_colorStep);
	ivec3 rgb8 = ivec3(
		(colorBase.x + stepIndex * colorStep.x) / 4096,
		(colorBase.y + stepIndex * colorStep.y) / 4096,
		(colorBase.z + stepIndex * colorStep.z) / 4096
	);
	ivec3 src5 = rgb8ToRgb5(rgb8, pixelCoord);
	gl_FragColor = gxWritePixel(src5, 0, true, storageCoord);
}
