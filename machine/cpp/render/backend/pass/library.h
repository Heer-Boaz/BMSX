/*
 * library.h - Render pass library and registry
 *
 * Manages render pass registration, state, and execution.
 */

#ifndef BMSX_RENDERPASSLIB_H
#define BMSX_RENDERPASSLIB_H

#include "render/gx_gpu_presentation.h"
#include "../backend.h"
#include "../../graph/graph.h"
#include "../../host_overlay/commands.h"
#include "../../shared/submissions.h"
#include "render/post/device_quantize/lut.h"
#include <array>
#include <string>
#include <vector>
#include <unordered_map>
#include <memory>
#include <optional>
#include <stdexcept>
#include <type_traits>
#include <utility>

namespace bmsx {

class VideoPresenter;
class RenderGraphRuntime;


/* ============================================================================
 * Render pass state types
 * ============================================================================ */

struct GxGpuPipelineState {
	i32 width = 0;
	i32 height = 0;
};

struct CRTPipelineOptions {
	bool applyNoise = true;
	f32 noiseIntensity = 0.4f;
	bool applyColorBleed = true;
	std::array<f32, 3> colorBleed = {0.02f, 0.0f, 0.0f};
	bool applyScanlines = true;
	bool applyBlur = true;
	bool applyGlow = true;
	bool applyFringing = true;
	bool applyAperture = false;
	f32 blurIntensity = 0.6f;
	std::array<f32, 3> glowColor = {0.12f, 0.10f, 0.09f};
};

struct PresentPipelineState {
	i32 width = 0;
	i32 height = 0;
	i32 srcWidth = 0;
	i32 srcHeight = 0;
	TextureHandle colorTex = nullptr;
	TextureHandle targetColorTex = nullptr;
};

struct CRTPipelineState {
	i32 width = 0;
	i32 height = 0;
	i32 srcWidth = 0;
	i32 srcHeight = 0;
	// Target pixels per source pixel on each axis: 1 or 2.
	i32 scale = 0;
	u32 noisePhase = 0u;
	TextureHandle colorTex = nullptr;
	CRTPipelineOptions options;
};

struct DeviceQuantizePipelineState {
	i32 width = 0;
	i32 height = 0;
	TextureHandle colorTex = nullptr;
	const DeviceQuantizeLuts* luts = nullptr;
	u64 configurationRevision = 0xffffffffffffffffull;
};

struct Host2DPipelineState {
	i32 width = 0;
	i32 height = 0;
	i32 overlayWidth = 0;
	i32 overlayHeight = 0;
	f64 time = 0.0;
	f64 delta = 0.0;
	TextureHandle frameTexture = nullptr;
	i32 frameWidth = 0;
	i32 frameHeight = 0;
};

struct HostOverlayPipelineState : Host2DPipelineState {
	const Host2DKind* commandKinds = nullptr;
	const Host2DRef* commandRefs = nullptr;
	size_t commandCount = 0;
};

struct HostMenuPipelineState : Host2DPipelineState {
	const Host2DKind* commandKinds = nullptr;
	const Host2DRef* commandRefs = nullptr;
	size_t commandCount = 0;
};

struct RenderPassStateStorage {
	GxGpuPipelineState gxGpu;
	PresentPipelineState present;
	CRTPipelineState crt;
	DeviceQuantizePipelineState deviceQuantize;
	HostOverlayPipelineState hostOverlay;
	HostMenuPipelineState hostMenu;
};

/* ============================================================================
 * Render pass definition
 * ============================================================================ */

using RenderPassId = std::string;
using RenderPassInstanceHandle = void*;

struct RenderPassDef {
	RenderPassId id;
	std::string name;

	std::string vsCode;
	std::string fsCode;

	struct BindingLayout {
		std::vector<std::string> uniforms;
		std::vector<std::string> textures;
		std::vector<std::string> samplers;
	};
	std::optional<BindingLayout> bindingLayout;

	using RenderGraphSlot = bmsx::RenderGraphSlot;
	using RenderGraphPassContext = bmsx::RenderGraphPassContext;

	struct RenderPassGraphDef {
		using PresentInput = bmsx::RenderGraphPresentInput;
		std::vector<bmsx::RenderGraphSlot> reads;
		std::vector<bmsx::RenderGraphSlot> writes;
		PresentInput presentInput = PresentInput::Auto;
		bool skip = false;
		void (*writeState)(const RenderGraphPassContext&, RenderPassStateStorage&) = nullptr;
	};
	std::optional<RenderPassGraphDef> graph;

	void (*exec)(
		GPUBackend*,
		VideoPresenter*,
		void*,
		RenderPassStateStorage&,
		void*,
		const GxGpuPresentation&
	) = nullptr;
	void (*bootstrap)(GPUBackend*, void*) = nullptr;
	void (*teardown)(GPUBackend*, void*) = nullptr;
	bool (*shouldExecute)(VideoPresenter*, void*) = nullptr;
	void* context = nullptr;

	bool stateOnly = false;
	bool present = false;
	bool writesDepth = false;
	bool depthTest = false;
	bool depthWrite = false;
};

template<typename Backend, typename State, State RenderPassStateStorage::* StateMember, void (*Render)(Backend&, const State&)>
void executeStateRenderPass(
	GPUBackend* backend,
	VideoPresenter*,
	void*,
	RenderPassStateStorage& state,
	void*,
	const GxGpuPresentation&
) {
	auto& typedBackend = *static_cast<Backend*>(backend);
	const auto& typedState = state.*StateMember;
	Render(typedBackend, typedState);
}

template<typename Backend, typename Pipeline, typename State, State RenderPassStateStorage::* StateMember, void (*Render)(Backend&, Pipeline&, const State&)>
void executePipelineRenderPass(
	GPUBackend* backend,
	VideoPresenter*,
	void*,
	RenderPassStateStorage& state,
	void* context,
	const GxGpuPresentation&
) {
	auto& typedBackend = *static_cast<Backend*>(backend);
	auto& typedPipeline = *static_cast<Pipeline*>(context);
	const auto& typedState = state.*StateMember;
	Render(typedBackend, typedPipeline, typedState);
}

template<typename Backend, void (*Bootstrap)(Backend&)>
void bootstrapBackendRenderPass(GPUBackend* backend, void*) {
	auto& typedBackend = *static_cast<Backend*>(backend);
	Bootstrap(typedBackend);
}

template<typename Backend, void (*Teardown)(Backend&)>
void teardownBackendRenderPass(GPUBackend* backend, void*) {
	auto& typedBackend = *static_cast<Backend*>(backend);
	Teardown(typedBackend);
}

template<typename Backend, typename Pipeline, void (*Bootstrap)(Backend&, Pipeline&)>
void bootstrapPipelineRenderPass(GPUBackend* backend, void* context) {
	auto& typedBackend = *static_cast<Backend*>(backend);
	auto& typedPipeline = *static_cast<Pipeline*>(context);
	Bootstrap(typedBackend, typedPipeline);
}

template<typename Backend, typename Pipeline, void (*Teardown)(Backend&, Pipeline&)>
void teardownPipelineRenderPass(GPUBackend* backend, void* context) {
	auto& typedBackend = *static_cast<Backend*>(backend);
	auto& typedPipeline = *static_cast<Pipeline*>(context);
	Teardown(typedBackend, typedPipeline);
}

void setPresentationHistoryGraph(RenderPassDef& desc, RenderPassDef::RenderGraphSlot historySlot);
bool shouldUpdatePresentationHistoryA(VideoPresenter* presenter, void* context);
bool shouldUpdatePresentationHistoryB(VideoPresenter* presenter, void* context);
void setGxGpuGraph(RenderPassDef& desc);
void setAutoPresentGraph(RenderPassDef& desc);
void setAutoCRTGraph(RenderPassDef& desc);
void setDeviceQuantizeGraph(RenderPassDef& desc, RenderGraphSlot target);
bool shouldExecuteAutoPresentPass(VideoPresenter* presenter, void*);
bool shouldExecuteAutoCRTPass(VideoPresenter* presenter, void*);
bool shouldExecuteDeviceQuantizePass(VideoPresenter* presenter, void*);
void registerFrameResolvePass(RenderPassLibrary& registry);

/* ============================================================================
 * RenderPassLibrary
 * ============================================================================ */

class RenderPassLibrary {
public:
	RenderPassLibrary(GPUBackend* backend, VideoPresenter* presenter);
	~RenderPassLibrary();

	VideoPresenter* presenter() const { return m_presenter; }

	void registerPass(const RenderPassDef& desc);
	bool has(const std::string& id) const;

	template<typename T>
	T& getStateRef(const std::string& id) {
		auto it = m_registered.find(id);
		if (it == m_registered.end()) {
			throw BMSX_RUNTIME_ERROR("Render pass '" + id + "' not found");
		}
		return stateRef<T>(it->second.state);
	}

	void execute(const std::string& id, void* fbo, const GxGpuPresentation& output);
	void writeGraphState(
		const std::string& id,
		const RenderPassDef::RenderGraphPassContext& ctx,
		void (*writeState)(const RenderGraphPassContext&, RenderPassStateStorage&)
	);

	const std::vector<RenderPassDef>& getPipelinePasses() const { return m_passes; }
	i32 findPipelinePassIndex(const std::string& id) const;

	void setPassEnabled(const std::string& id, bool enabled);
	bool isPassEnabled(const std::string& id) const;

	std::unique_ptr<RenderGraphRuntime> buildRenderGraph();

private:
	struct RegisteredPassRec {
		std::string id;
		void (*exec)(
			GPUBackend*,
			VideoPresenter*,
			void*,
			RenderPassStateStorage&,
			void*,
			const GxGpuPresentation&
		) = nullptr;
		void* context = nullptr;
		RenderPassInstanceHandle pipelineHandle = nullptr;
		RenderPassStateStorage state;
		std::optional<RenderPassDef::BindingLayout> bindingLayout;
		bool present = false;
	};

	template<typename T>
	static T& stateRef(RenderPassStateStorage& state) {
		if constexpr (std::is_same_v<T, PresentPipelineState>) return state.present;
		else if constexpr (std::is_same_v<T, CRTPipelineState>) return state.crt;
		else if constexpr (std::is_same_v<T, DeviceQuantizePipelineState>) return state.deviceQuantize;
		else if constexpr (std::is_same_v<T, HostOverlayPipelineState>) return state.hostOverlay;
		else if constexpr (std::is_same_v<T, HostMenuPipelineState>) return state.hostMenu;
		else static_assert(!std::is_same_v<T, T>, "Unsupported render pass state type");
	}

	template<typename T>
	static const T& stateRef(const RenderPassStateStorage& state) {
		return stateRef<T>(const_cast<RenderPassStateStorage&>(state));
	}

	GPUBackend* m_backend;
	VideoPresenter* m_presenter;
	std::vector<RenderPassDef> m_passes;
	std::unordered_map<std::string, RegisteredPassRec> m_registered;
	std::unordered_map<std::string, bool> m_passEnabled;
};

TextureHandle presentedHistoryTexture(const RenderPassDef::RenderGraphPassContext& ctx);
void writeCRTPresenterState(const VideoPresenter& presenter, CRTPipelineState& crtState);

} // namespace bmsx

#endif // BMSX_RENDERPASSLIB_H
