import { IO_INP_KEYS, IO_INP_OUTPUT_STATUS } from 'bmsx-spec/bmsx/io';
import { IO_WORD_SIZE } from 'bmsx-spec/bmsx/memory_map';
import { Memory } from '../../memory/memory';
import type { SystemController } from '../system/controller';
import type { InputControllerState } from './save_state';
import { InputControllerOutputPort } from './output_port';
import {
	createInputControllerSnapshot,
	INPUT_CONTROLLER_POINTER_WHEEL_WORD,
	INPUT_CONTROLLER_PORT_WORD_COUNT,
	INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT,
	type InputControllerInputSource,
	InputControllerSampleContext,
	storeInputControllerSnapshotWords,
} from './contracts';

/** Input ports: at every VBlank edge the registers take the levels of the host's controls. */
export class InputController {
	/** The latched words, as the registers show them. */
	private readonly words = new Uint32Array(INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT);
	private supervisorRequestLineWasHigh = false;
	private readonly snapshot = createInputControllerSnapshot();
	private readonly outputPort: InputControllerOutputPort;

	public constructor(
		private readonly memory: Memory,
		private readonly input: InputControllerInputSource,
		private readonly system: SystemController,
	) {
		this.outputPort = new InputControllerOutputPort(memory, input);
	}

	public reset(): void {
		this.words.fill(0);
		this.supervisorRequestLineWasHigh = false;
		this.outputPort.port = 0;
		this.outputPort.intensityQ16 = 0;
		this.outputPort.durationMs = 0;
		this.mirror();
	}

	public onVblankEdge(): void {
		const words = this.words;
		this.input.sampleInputControllerSnapshot(
			this.snapshot,
			this.system.supervisorContextActive()
				? InputControllerSampleContext.Supervisor
				: InputControllerSampleContext.Normal,
		);
		// The wheel turns a free-running counter.
		const wheel = words[INPUT_CONTROLLER_POINTER_WHEEL_WORD];
		storeInputControllerSnapshotWords(this.snapshot, words, 0);
		words[INPUT_CONTROLLER_POINTER_WHEEL_WORD] += wheel;
		this.mirrorWords();
		const supervisorRequestLineHigh = this.input.supervisorRequestLineHigh();
		if (supervisorRequestLineHigh && !this.supervisorRequestLineWasHigh) {
			this.system.requestSupervisorLineEdge();
		}
		this.supervisorRequestLineWasHigh = supervisorRequestLineHigh;
	}

	public captureState(): InputControllerState {
		return {
			words: Array.from(this.words),
			supervisorRequestLineHigh: this.supervisorRequestLineWasHigh,
			outputPort: this.outputPort.port,
			outputIntensityQ16: this.outputPort.intensityQ16,
			outputDurationMs: this.outputPort.durationMs,
		};
	}

	public restoreState(state: InputControllerState): void {
		this.words.set(state.words);
		this.supervisorRequestLineWasHigh = state.supervisorRequestLineHigh;
		this.outputPort.port = state.outputPort;
		this.outputPort.intensityQ16 = state.outputIntensityQ16;
		this.outputPort.durationMs = state.outputDurationMs;
		this.mirror();
	}

	private mirrorWords(): void {
		const memory = this.memory, words = this.words;
		for (let word = 0; word < INPUT_CONTROLLER_PORT_WORD_COUNT; word += 1) {
			memory.writeIoU32(IO_INP_KEYS + word * IO_WORD_SIZE, words[word]);
		}
		memory.writeIoU32(IO_INP_OUTPUT_STATUS, words[INPUT_CONTROLLER_PORT_WORD_COUNT]);
	}

	private mirror(): void {
		this.mirrorWords();
		this.outputPort.mirror();
	}
}
