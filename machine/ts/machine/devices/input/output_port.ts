import {
	IO_INP_OUTPUT_CTRL,
	IO_INP_OUTPUT_DURATION_MS,
	IO_INP_OUTPUT_INTENSITY_Q16,
	IO_INP_OUTPUT_PORT,
} from 'bmsx-spec/bmsx/io';
import { Memory } from '../../memory/memory';
import {
	decodeInputOutputIntensityQ16,
	INP_OUTPUT_CTRL_APPLY,
	INPUT_CONTROLLER_PAD_COUNT,
	type InputControllerInputSource,
} from './contracts';

const REGISTER_WRITE_ADDRS = [
	IO_INP_OUTPUT_PORT,
	IO_INP_OUTPUT_INTENSITY_Q16,
	IO_INP_OUTPUT_DURATION_MS,
] as const;

export class InputControllerOutputPort {
	public port = 0;
	public intensityQ16 = 0;
	public durationMs = 0;

	public constructor(
		private readonly memory: Memory,
		private readonly input: InputControllerInputSource,
	) {
		for (const addr of REGISTER_WRITE_ADDRS) {
			this.memory.mapIoWrite(addr, this, InputControllerOutputPort.writeRegister);
		}
		this.memory.mapIoWrite(IO_INP_OUTPUT_CTRL, this, InputControllerOutputPort.writeControl);
	}

	public mirror(): void {
		this.memory.writeIoU32(IO_INP_OUTPUT_PORT, this.port);
		this.memory.writeIoU32(IO_INP_OUTPUT_INTENSITY_Q16, this.intensityQ16);
		this.memory.writeIoU32(IO_INP_OUTPUT_DURATION_MS, this.durationMs);
		this.memory.writeIoU32(IO_INP_OUTPUT_CTRL, 0);
	}

	private static writeRegister(context: InputControllerOutputPort, addr: number, value: number): void {
		switch (addr) {
			case IO_INP_OUTPUT_PORT:
				context.port = value;
				return;
			case IO_INP_OUTPUT_INTENSITY_Q16:
				context.intensityQ16 = value;
				return;
			case IO_INP_OUTPUT_DURATION_MS:
				context.durationMs = value;
				return;
		}
	}

	private static writeControl(context: InputControllerOutputPort, _addr: number, value: number): void {
		if (value === INP_OUTPUT_CTRL_APPLY) {
			context.input.applyInputControllerVibrationEffect(
				(context.port >>> 0) & (INPUT_CONTROLLER_PAD_COUNT - 1),
				context.durationMs,
				decodeInputOutputIntensityQ16(context.intensityQ16),
			);
		}
		context.memory.writeIoU32(IO_INP_OUTPUT_CTRL, 0);
	}
}
