export class ApuQueueState {
	public time = 0;
	public dest = 0;
	public head = 0;
	public count = 0;
	public taken = 0;
	public purge = 0;
}

export class ApuTransferState {
	public fifo: Uint32Array = new Uint32Array(48);
	public head = 0;
	public count = 0;
	public address = 0;
	public mode = 0;
	public remaining = 0;
	public decoder = 0;
	public reserved = 0;
	public stop = 0;
	public download: Uint32Array = new Uint32Array(24);
}

export class ApuEffectsState {
	public registers: Uint32Array = new Uint32Array(17);
	public headA = 0;
	public headB = 0;
	public phase = 0;
	public previous: Int32Array = new Int32Array(2);
	public damped: Int32Array = new Int32Array(4);
	public writes: Int32Array = new Int32Array(8);
}

export class ApuVoiceState {
	public words: Uint32Array = new Uint32Array(64);
	public bank = 0;
	public position = 0;
	public remainder = 0;
	public step = 0;
	public gain = 0;
	public level = 0;
	public stage = 0;
	public reflected = 0;
	public exitLoop = 0;
	public fadeLength = 0;
	public fadeLeft = 0;
	public fadeToTarget = false;
	public fadeStep = 0;
	public fadeRest = 0;
	public fadeError = 0;
	public z1 = 0;
	public z2 = 0;
	public decoder = 0;
	public nextCode = 0;
	public publishedPos = 0;
	public publishedFrac = 0;
	public publishedEnv = 0;
	public publishedStep = 0;
	public endTag = 0;
	public endTime = 0;
}

export class AudioControllerState {
	public registers: Uint32Array = new Uint32Array(57);
	public music = new ApuQueueState();
	public live = new ApuQueueState();
	public musicWords: Uint32Array = new Uint32Array(768);
	public liveWords: Uint32Array = new Uint32Array(96);
	public transfer = new ApuTransferState();
	public effects = new ApuEffectsState();
	public voices = Array.from({ length: 32 }, () => new ApuVoiceState());
	public active = 0;
	public paused = 0;
	public ended = 0;
	public marked = 0;
	public late = 0;
	public alarmArmed = 0;
	public dac = 0;
	public sampleCarry = 0;
	public sampleSequence = 0;
	public apuFaultCode = 0;
	public apuFaultDetail = 0;
	public sampleRam: Uint8Array;
	public raised = 0;
	public newEnd = 0;
	public newMark = 0;
}

function copyApuQueueState(target: ApuQueueState, state: ApuQueueState): void {
	target.time = state.time;
	target.dest = state.dest;
	target.head = state.head;
	target.count = state.count;
	target.taken = state.taken;
	target.purge = state.purge;
}

function copyApuTransferState(target: ApuTransferState, state: ApuTransferState): void {
	target.fifo.set(state.fifo);
	target.head = state.head;
	target.count = state.count;
	target.address = state.address;
	target.mode = state.mode;
	target.remaining = state.remaining;
	target.decoder = state.decoder;
	target.reserved = state.reserved;
	target.stop = state.stop;
	target.download.set(state.download);
}

function copyApuEffectsState(target: ApuEffectsState, state: ApuEffectsState): void {
	target.registers.set(state.registers);
	target.headA = state.headA;
	target.headB = state.headB;
	target.phase = state.phase;
	target.previous.set(state.previous);
	target.damped.set(state.damped);
	target.writes.set(state.writes);
}

function copyApuVoiceState(target: ApuVoiceState, state: ApuVoiceState): void {
	target.words.set(state.words);
	target.bank = state.bank;
	target.position = state.position;
	target.remainder = state.remainder;
	target.step = state.step;
	target.gain = state.gain;
	target.level = state.level;
	target.stage = state.stage;
	target.reflected = state.reflected;
	target.exitLoop = state.exitLoop;
	target.fadeLength = state.fadeLength;
	target.fadeLeft = state.fadeLeft;
	target.fadeToTarget = state.fadeToTarget;
	target.fadeStep = state.fadeStep;
	target.fadeRest = state.fadeRest;
	target.fadeError = state.fadeError;
	target.z1 = state.z1;
	target.z2 = state.z2;
	target.decoder = state.decoder;
	target.nextCode = state.nextCode;
	target.publishedPos = state.publishedPos;
	target.publishedFrac = state.publishedFrac;
	target.publishedEnv = state.publishedEnv;
	target.publishedStep = state.publishedStep;
	target.endTag = state.endTag;
	target.endTime = state.endTime;
}

/** Everything but sample RAM. */
export function copyAudioDeviceState(target: AudioControllerState, state: AudioControllerState): void {
	target.registers.set(state.registers);
	copyApuQueueState(target.music, state.music);
	copyApuQueueState(target.live, state.live);
	target.musicWords.set(state.musicWords);
	target.liveWords.set(state.liveWords);
	copyApuTransferState(target.transfer, state.transfer);
	copyApuEffectsState(target.effects, state.effects);
	for (let i = 0; i < 32; ++i) copyApuVoiceState(target.voices[i], state.voices[i]);
	target.active = state.active;
	target.paused = state.paused;
	target.ended = state.ended;
	target.marked = state.marked;
	target.late = state.late;
	target.alarmArmed = state.alarmArmed;
	target.dac = state.dac;
	target.sampleCarry = state.sampleCarry;
	target.sampleSequence = state.sampleSequence;
	target.apuFaultCode = state.apuFaultCode;
	target.apuFaultDetail = state.apuFaultDetail;
	target.raised = state.raised;
	target.newEnd = state.newEnd;
	target.newMark = state.newMark;
}

export function copyAudioState(target: AudioControllerState, state: AudioControllerState): void {
	copyAudioDeviceState(target, state);
	target.sampleRam.set(state.sampleRam);
}
