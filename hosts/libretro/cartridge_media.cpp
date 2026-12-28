#include "cartridge_media.h"

namespace bmsx {

CartridgeCardMedia cartridgeMediaFromPackage(const CartridgePackage& package) {
	CartridgeCardMedia media;
	if (package.manifest.romPresent) media.rom = package.bytes;
	media.ramByteCount = package.manifest.ramByteCount;
	media.mailboxPresent = package.manifest.mailboxPresent;
	return media;
}

} // namespace bmsx
