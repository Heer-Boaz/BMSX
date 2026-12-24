export type InputControllerState = {
	words: number[]; // INPUT_CONTROLLER_SNAPSHOT_WORD_COUNT words
	supervisorRequestLineHigh: boolean;
	outputPort: number;
	outputIntensityQ16: number;
	outputDurationMs: number;
};
