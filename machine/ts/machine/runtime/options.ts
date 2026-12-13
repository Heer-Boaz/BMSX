import type { CartridgeCardMedia } from '../devices/cartridge/contracts';
import type { MachineModelSpec } from '../../spec/bmsx/model';

export type RuntimeOptions = {
	systemRomBytes: Uint8Array;
	cartridge: CartridgeCardMedia | null;
	machineModel: MachineModelSpec;
};
