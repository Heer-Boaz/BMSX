#pragma once

#include "machine/devices/cartridge/contracts.h"
#include "spec/rompack/image.h"

namespace bmsx {

CartridgeCardMedia cartridgeMediaFromPackage(const CartridgePackage& package);

} // namespace bmsx
