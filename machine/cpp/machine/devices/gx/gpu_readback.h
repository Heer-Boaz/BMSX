#pragma once

#include "machine/devices/dma/controller.h"
#include "spec/gx/gp0.h"
#include "spec/gx/vram.h"

#include <span>
#include <utility>

namespace bmsx {

constexpr u8 GX_GPU_READBACK_IDLE = 0u;
constexpr u8 GX_GPU_READBACK_PENDING = 1u;
constexpr u8 GX_GPU_READBACK_READY = 2u;

struct GxGpuReadbackState {
	u8 phase = GX_GPU_READBACK_IDLE;
	u32 x = 0u;
	u32 y = 0u;
	u32 vramYAddressExtensionWord = 0u;
	u32 width = 0u;
	u32 height = 0u;
	u32 column = 0u;
	u32 row = 0u;
};

// Only a hardware renderer must synchronize these words back to the CPU.
struct GxGpuReadbackRequest {
	u32 x;
	u32 y;
	u32 width;
	u32 height;
	u32 vramYAddressExtensionWord;
};

class GxGpuReadbackPort {
public:
	explicit GxGpuReadbackPort(DmaController& dmaController) : m_dmaController(dmaController) {}

	u8 phase() const { return m_state.phase; }

	GxGpuReadbackRequest request() const {
		// The last GPUREAD word also fetches the next column of an odd transfer.
		const u32 width = m_state.width + (m_state.width & m_state.height & 1u);
		return {m_state.x, m_state.y, width, m_state.height, m_state.vramYAddressExtensionWord};
	}

	void completeReadback() {
		m_state.phase = GX_GPU_READBACK_READY;
		updateDmaRequest();
	}

private:
	friend class GxGpu;

	// C0 stops the FIFO at the current rendering cursor. No later command can
	// enter the arena until the guest consumes the final pair or aborts.
	void activate(u32 positionWord, u32 sizeWord, u32 vramYAddressExtensionWord) {
		m_state.x = positionWord & (GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u);
		m_state.y = gxGpuVramYAddress(positionWord >> 16u, vramYAddressExtensionWord);
		m_state.vramYAddressExtensionWord = vramYAddressExtensionWord;
		m_state.width = gxGpuTransferWidth(sizeWord);
		m_state.height = gxGpuTransferHeight(sizeWord);
		m_state.phase = GX_GPU_READBACK_PENDING;
	}

	u32 readWord(std::span<const u16> vram) {
		constexpr u32 xMask = GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u;
		const u32 yMask = gxGpuVramYAddressMask(m_state.vramYAddressExtensionWord)
			& static_cast<u32>(vram.size() / GX_GPU_VRAM_X_ADDRESS_PERIOD - 1u);
		u32 word = 0u;
		for (u32 shift = 0u; shift < 32u; shift += 16u) {
			const u32 x = (m_state.x + m_state.column) & xMask;
			const u32 row = ((m_state.y + m_state.row) & yMask) * GX_GPU_VRAM_X_ADDRESS_PERIOD;
			word |= static_cast<u32>(vram[row + x]) << shift;
			if (++m_state.column != m_state.width) continue;
			m_state.column = 0u;
			if (++m_state.row != m_state.height) continue;
			// A partial pair still drives both halves, wrapping X on the same line.
			if (!shift) word |= static_cast<u32>(vram[row + ((x + 1u) & xMask)]) << 16u;
			reset();
			return word;
		}
		if (m_dmaReadEnabled) updateDmaRequest();
		return word;
	}

	void reset() {
		m_state = {};
		updateDmaRequest();
	}

	// A resumed transfer fetches its data from VRAM at the saved cursor.
	GxGpuReadbackState captureState() const {
		GxGpuReadbackState state = m_state;
		if (state.phase != GX_GPU_READBACK_IDLE) state.phase = GX_GPU_READBACK_PENDING;
		return state;
	}

	void swapContext(GxGpuReadbackState& context) {
		if (m_state.phase == GX_GPU_READBACK_READY) m_state.phase = GX_GPU_READBACK_PENDING;
		std::swap(m_state, context);
		updateDmaRequest();
	}

	void setDmaReadEnabled(bool enabled) {
		m_dmaReadEnabled = enabled;
		updateDmaRequest();
	}

	void updateDmaRequest() {
		const u32 words = m_dmaReadEnabled && m_state.phase == GX_GPU_READBACK_READY
			? ((m_state.height - m_state.row) * m_state.width - m_state.column + 1u) >> 1u : 0u;
		m_dmaController.setEndpointCapacity(DmaEndpoint::GpuRead, words);
	}

	GxGpuReadbackState m_state;
	bool m_dmaReadEnabled = false;
	DmaController& m_dmaController;
};

} // namespace bmsx
