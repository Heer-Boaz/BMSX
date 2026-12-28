layout(std140) uniform CRTUniforms {
	vec2 resolution;
	float srcTexelX;
	float neighbours;
	vec2 noiseOffset;
	float noiseIntensity;
	float blurIntensity;
	vec3 colorBleed;
	float enableColorBleed;
	vec3 glowColor;
	float enableGlow;
	float enableScanlines;
	float enableBlur;
	float enableFringing;
	float enableAperture;
} u;
