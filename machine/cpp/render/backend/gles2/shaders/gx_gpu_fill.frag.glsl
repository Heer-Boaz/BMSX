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

#ifndef GX_GPU_FIXED_COLOR_PLANE
#define GX_GPU_FIXED_COLOR_PLANE 0
#endif

#if GX_GPU_FIXED_COLOR_PLANE
varying vec4 v_colorPlane[5];
#else
varying vec4 v_color;
#endif

#if GX_GPU_FIXED_COLOR_PLANE
ivec3 fixedColor8(ivec2 logicalCoord) {
	return gxColorPlaneBytes(v_colorPlane[0], v_colorPlane[1], v_colorPlane[2],
		v_colorPlane[3], v_colorPlane[4], logicalCoord);
}
#endif

void main() {
	ivec2 storageCoord = ivec2(gl_FragCoord.xy);
	ivec2 logicalCoord = gxLogicalCoord(storageCoord);
#if GX_GPU_FIXED_COLOR_PLANE
	ivec3 src5 = rgb8ToRgb5(fixedColor8(logicalCoord), logicalCoord);
#else
	ivec3 src5 = rgb8ToRgb5(ivec3(v_color.rgb), logicalCoord);
#endif
	gl_FragColor = gxWritePixel(src5, 0, true, storageCoord);
}
