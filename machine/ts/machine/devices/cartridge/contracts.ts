export type CartridgeCardMedia = {
	rom: Uint8Array | null;
	ramByteCount: number | null;
	mailboxPresent: boolean;
};

export type CartridgeMailboxState = {
	dataWord: number;
	controlWord: number;
	irqPending: boolean;
};

export type CartridgeCardState = {
	ram: Uint8Array | null;
	mailbox: CartridgeMailboxState | null;
};

export type CartridgeControllerState = {
	card: CartridgeCardState | null;
	imageFault: number;
	imageFaultAddress: number;
};

export type CartridgeByteView = {
	bytes: Uint8Array;
	byteOffset: number;
	byteLength: number;
};
