// Runs the system ROM on stdin and prints what it returned:
//   bmsx_execute_rom [budget] [--collect-at-halt]
#include "machine/cpu/cpu.h"
#include "machine/devices/irq/controller.h"
#include "machine/memory/memory.h"
#include "spec/bmsx/model.h"
#include <iostream>
#include <iterator>
#include <string>
#include <string_view>
#include <vector>

using namespace bmsx;

int main(int argc, char** argv) {
	const bool collectAtHalt = argc == 3 && std::string_view(argv[2]) == "--collect-at-halt";
	if (argc > 2 && !collectAtHalt) return 2;
	const std::vector<u8> bytes(std::istreambuf_iterator<char>(std::cin), {});
	Memory memory(MemoryInit{bytes, std::nullopt}, PSX_MACHINE_SPEC.ramBytes);
	IrqController irq(memory);
	ExecutionAddressSpace addresses(memory);
	CPU cpu(memory, irq, addresses);
	cpu.reset();
	cpu.run(argc >= 2 ? std::stoi(argv[1]) : 100000);
	while (collectAtHalt && cpu.isHaltedUntilIrq()) {
		cpu.collectHeap();
		cpu.clearHaltUntilIrq();
		cpu.run(cpu.instructionBudgetRemaining);
	}
	auto results = cpu.readCompletionValues();
	std::cout << "budget " << cpu.instructionBudgetRemaining << " fault " << cpu.readLuaFaultReasonWord() << "\n";
	for (size_t i = 0; i < results.size(); ++i) {
		const auto value = results.get(i);
		if (valueIsString(value))
			std::cout << "S " << cpu.stringPool().toString(asStringId(value)) << "\n";
		else
			std::cout << std::hex << static_cast<unsigned>(valueTag(value)) << ' ' << (valueTag(value) <= ValueTag::True ? 0u : valuePayload(value)) << "\n";
	}
	return 0;
}
