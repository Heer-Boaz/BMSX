import type { ExecutionDomainId } from '../../../spec/blua32/execution_domain';

/** The first failed check of an image: the ROM address of the failing record and a host message. */
export type ExecutionImageFault = { address: number; reason: string };

/**
 * A published image: what the CPU keeps of a validated ROM image. Code and
 * constants are read in place through the prototypes.
 */
export type Blua32ExecutionImage = {
	readonly executionDomainId: ExecutionDomainId;
	readonly irqFunctionAddress: number;
	readonly staticEnd: number;
	// The image's own global name records (BLUA32_GLOBAL_NAME_RECORD_SIZE bytes
	// each), naming the slots from globalNameBase on.
	readonly globalNames: Uint32Array;
	readonly globalNameBase: number;
};
