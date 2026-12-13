#pragma once

#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"
#include "blua32_test_rom.h"
#include "cartridge_fixture.h"

namespace bmsx::test {
struct Number32Machine {
	Blua32TestRom rom;
	Memory memory;
	IrqController irq;
	ExecutionAddressSpace addresses;
	CPU cpu;
	Number32Machine(const Blua32TestImage& image, bool normal = true, u32 bssByteCount = 0)
		: rom(encodeBlua32TestRom(RomImageDomain::System, image, bssByteCount)),
		  memory(MemoryInit{rom.bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes), irq(memory), addresses(memory),
		  cpu(memory, irq, addresses) {
		cpu.reset();
		if (!normal) cpu.setExecutionHook({[](void*, ExecutionDomainId, u32) { return false; }, nullptr, ALL_EXECUTION_DOMAINS_MASK, 0u});
	}
};
} // namespace bmsx::test
