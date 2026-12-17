#include "render/backend/backend.h"
#include "render/backend/pass/library.h"
#include "render/post/crt/noise.h"
#include "render/post/crt/software/crt_processor.h"
#include "spec/bmsx/model.h"

#include <cmath>
#include <iostream>
#include <stdexcept>
#include <vector>

using namespace bmsx;

static void require(bool condition, const char* message) {
	if (!condition) throw std::runtime_error(message);
}

static void testNoise() {
	// One grain per target pixel, at twice the source size.
	constexpr i32 sourceWidth = 13, sourceHeight = 11, width = sourceWidth * 2, height = sourceHeight * 2;
	SoftwareBackend backend(width, height, PSX_MACHINE_SPEC.gxGpuVramBytes);
	backend.resizePresentationTarget(width, height);
	std::vector<u8> bytes(sourceWidth * sourceHeight * 4, 128u);
	const auto source = backend.createTexture(bytes.data(), sourceWidth, sourceHeight, RGBA8_LINEAR_TEXTURE_PARAMS);
	CRTPipelineState state;
	state.width = width;
	state.srcWidth = sourceWidth;
	state.height = height;
	state.srcHeight = sourceHeight;
	state.colorTex = source;
	state.options.applyNoise = true;
	state.options.applyColorBleed = state.options.applyGlow = state.options.applyBlur = false;
	state.options.applyScanlines = state.options.applyFringing = state.options.applyAperture = false;
	const auto noise = CRTPipeline::noiseTextureBytes();
	for (const u32 phase : {0u, 49152u, CRTPipeline::NOISE_PHASE_MASK}) {
		state.noisePhase = phase;
		CRTPipeline::Software::renderCRT(backend, state);
		for (u32 y = 0; y < height; ++y) for (u32 x = 0; x < width; ++x) {
			const u32 noiseX = (x + (phase & (CRTPipeline::NOISE_WIDTH - 1u))) & (CRTPipeline::NOISE_WIDTH - 1u);
			const u32 noiseY = (y + phase / CRTPipeline::NOISE_WIDTH) & (CRTPipeline::NOISE_HEIGHT - 1u);
			const u32 offset = (noiseY * CRTPipeline::NOISE_WIDTH + noiseX) * 4u;
			const f32 grain = (static_cast<f32>(noise[offset]) / 255.0f - 0.5f) * 0.65f
				+ (static_cast<f32>(noise[offset + 1u]) / 255.0f - 0.5f) * 0.35f;
			constexpr f32 center = 128.0f / 255.0f;
			const f32 amp = state.options.noiseIntensity * (0.2f + 0.8f * (1.0f - center));
			const i32 expected = static_cast<i32>(center * (1.0f + grain * amp) * 255.0f + 0.5f);
			const u32 pixel = backend.framebuffer()[y * width + x];
			for (const u32 shift : {0u, 8u, 16u})
				require(std::abs(static_cast<i32>((pixel >> shift) & 255u) - expected) <= 1,
					"software noise consumes the shared pixel/line table at the selected phase");
		}
	}
	backend.destroyTexture(source);
}

int main() {
	testNoise();
	std::cout << "CRT-SOFTWARE:PASS\n";
}
