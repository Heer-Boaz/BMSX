#pragma once

#include "common/types.h"

namespace bmsx {

class InputControllerInputSource;
class Memory;

class InputControllerOutputPort {
public:
	InputControllerOutputPort(Memory& memory, InputControllerInputSource& input);

	u32 port = 0;
	u32 intensityQ16 = 0;
	u32 durationMs = 0;

	void mirror() const;

private:
	void writeRegister(u32 addr, u32 value);
	void writeControl(u32 addr, u32 value);

	Memory& m_memory;
	InputControllerInputSource& m_input;
};

} // namespace bmsx
