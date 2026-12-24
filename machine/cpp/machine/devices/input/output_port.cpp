#include "machine/devices/input/output_port.h"

#include "spec/bmsx/io.h"
#include "machine/devices/input/contracts.h"
#include "machine/memory/memory.h"

namespace bmsx {

InputControllerOutputPort::InputControllerOutputPort(Memory& memory, InputControllerInputSource& input)
	: m_memory(memory)
	, m_input(input) {
	m_memory.mapIoWrite<&InputControllerOutputPort::writeRegister>(IO_INP_OUTPUT_PORT, *this);
	m_memory.mapIoWrite<&InputControllerOutputPort::writeRegister>(IO_INP_OUTPUT_INTENSITY_Q16, *this);
	m_memory.mapIoWrite<&InputControllerOutputPort::writeRegister>(IO_INP_OUTPUT_DURATION_MS, *this);
	m_memory.mapIoWrite<&InputControllerOutputPort::writeControl>(IO_INP_OUTPUT_CTRL, *this);
}

void InputControllerOutputPort::mirror() const {
	m_memory.writeIoU32(IO_INP_OUTPUT_PORT, port);
	m_memory.writeIoU32(IO_INP_OUTPUT_INTENSITY_Q16, intensityQ16);
	m_memory.writeIoU32(IO_INP_OUTPUT_DURATION_MS, durationMs);
	m_memory.writeIoU32(IO_INP_OUTPUT_CTRL, 0u);
}

void InputControllerOutputPort::writeRegister(u32 addr, u32 value) {
	switch (addr) {
		case IO_INP_OUTPUT_PORT:
			port = value;
			return;
		case IO_INP_OUTPUT_INTENSITY_Q16:
			intensityQ16 = value;
			return;
		case IO_INP_OUTPUT_DURATION_MS:
			durationMs = value;
			return;
	}
}

void InputControllerOutputPort::writeControl([[maybe_unused]] u32 addr, u32 value) {
	if (value == INP_OUTPUT_CTRL_APPLY) {
		m_input.applyInputControllerVibrationEffect(
			static_cast<i32>(port & static_cast<u32>(INPUT_CONTROLLER_PAD_COUNT - 1)),
			static_cast<f64>(durationMs),
			decodeInputOutputIntensityQ16(intensityQ16)
		);
	}
	m_memory.writeIoU32(IO_INP_OUTPUT_CTRL, 0u);
}

} // namespace bmsx
