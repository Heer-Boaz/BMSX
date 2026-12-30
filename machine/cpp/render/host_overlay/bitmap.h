#pragma once

#include "common/rgba_image.h"
#include "render/shared/submissions.h"
#include <utility>

namespace bmsx {

// Owned host pixels. Renderers keep a texture of each revision.
class HostBitmap {
public:
	const RgbaImage& image() const { return m_image; }
	u32 revision() const { return m_revision; }
	void update(RgbaImage image) {
		m_image = std::move(image);
		m_revision += 1u;
	}

private:
	RgbaImage m_image{};
	u32 m_revision = 0u;
};

struct HostBitmapRenderSubmission {
	const HostBitmap* bitmap = nullptr;
	RenderRectBounds area;
};

} // namespace bmsx
