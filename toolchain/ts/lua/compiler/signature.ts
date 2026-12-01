import type { ProgramTypeReference } from './record_types';

/** A concrete source contract. Names are linker symbols, never physical homes. */
export type ProgramSignature = {
	readonly name: string;
	readonly parameters: readonly ProgramTypeReference[];
	readonly results: readonly ProgramTypeReference[];
	/** Expanded read_heap..unsafe bits in the registered immutable wire order. */
	readonly effects: number;
	readonly variadic: boolean;
	readonly openResults: boolean;
	/** Source visibility; private signatures still have named manifest contracts. */
	readonly exported: boolean;
};

export type ProgramCapture = {
	/** Stable lexical declaration identity within the source compilation. */
	readonly declaration: string;
	readonly name: string;
	/** Captured storage type: Cell<T> reference for a mutable declaration. */
	readonly type: ProgramTypeReference;
	/** Offset relative to closure payload (+16); the first capture is at 8. */
	readonly offset: number;
	readonly mutable: boolean;
};

export type ProgramFunctionEnvironment = {
	readonly name: string;
	readonly captures: readonly ProgramCapture[];
};
