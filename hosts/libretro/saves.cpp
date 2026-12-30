#include "saves.h"

namespace bmsx {
namespace {
// Every pixel of the small picture is the average of those it covers.
void shrink(const RgbaImage& source, u8* output) {
	for (i32 y = 0; y < HostSaves::PICTURE_HEIGHT; ++y) {
		const i32 top = y * source.height / HostSaves::PICTURE_HEIGHT, bottom = (y + 1) * source.height / HostSaves::PICTURE_HEIGHT;
		for (i32 x = 0; x < HostSaves::PICTURE_WIDTH; ++x) {
			const i32 left = x * source.width / HostSaves::PICTURE_WIDTH, right = (x + 1) * source.width / HostSaves::PICTURE_WIDTH;
			u32 red = 0, green = 0, blue = 0;
			for (i32 row = top; row < bottom; ++row) {
				const u8* pixel = source.pixels.data() + static_cast<size_t>(row * source.width + left) * 4u;
				for (i32 column = left; column < right; ++column, pixel += 4) {
					red += pixel[0]; green += pixel[1]; blue += pixel[2];
				}
			}
			const u32 count = static_cast<u32>((bottom - top) * (right - left));
			*output++ = static_cast<u8>(red / count);
			*output++ = static_cast<u8>(green / count);
			*output++ = static_cast<u8>(blue / count);
			*output++ = 255;
		}
	}
}

RgbaImage pictureImage(std::span<const u8> bytes) {
	return {HostSaves::PICTURE_WIDTH, HostSaves::PICTURE_HEIGHT, {bytes.begin(), bytes.end()}};
}
}

void HostSaves::readPictures() {
	std::array<u8, PICTURE_BYTES> bytes;
	for (size_t slot = 0; slot < SLOTS; ++slot) m_pictures[slot].update(read(slot, bytes) ? pictureImage(bytes) : RgbaImage{});
}

bool HostSaves::write(size_t slot, const RgbaImage& frame, std::span<u8> save) {
	const auto picture = save.first(PICTURE_BYTES);
	shrink(frame, picture.data());
	if (!m_storage.write(static_cast<unsigned>(slot), save.data(), save.size())) return false;
	m_pictures[slot].update(pictureImage(picture));
	return true;
}

} // namespace bmsx
