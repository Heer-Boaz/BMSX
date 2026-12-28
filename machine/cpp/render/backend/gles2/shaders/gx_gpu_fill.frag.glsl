#ifdef GX_GPU_FRAMEBUFFER_FETCH_ARM
#extension GL_ARM_shader_framebuffer_fetch : require
#elif defined(GX_GPU_FRAMEBUFFER_FETCH_EXT)
#extension GL_EXT_shader_framebuffer_fetch : require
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

#if GX_GPU_PLANES
#include "gx_gpu_plane.glsl"
#else
varying vec3 v_color;
#endif

void main() {
	ivec2 storageCoord = ivec2(gl_FragCoord.xy);
	ivec2 logicalCoord = gxLogicalCoord(storageCoord);
#if GX_GPU_PLANES
	vec3 src5 = rgb8ToRgb5(gxPolygonColor(logicalCoord), logicalCoord);
#else
	vec3 src5 = rgb8ToRgb5(v_color, logicalCoord);
#endif
	gl_FragColor = gxWritePixel(src5, 0.0, true, storageCoord);
}
