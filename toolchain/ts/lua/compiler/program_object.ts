import type { NumberConstant } from '../number';
import type {
	Program,
	ProgramConstant,
	ProgramModuleProto,
	ProgramRuntimeSymbols,
	ProgramTableTemplate,
	Proto,
} from './program';
import type { LuaBinaryOperator, LuaSourceRange, LuaUnaryOperator } from '../syntax/ast';

export type ProgramObjectVectorTable = {
	resetProtoIndex: number;
	sectionInitProtoIndex: number;
	irqProtoIndex: number;
	exceptionProtoIndex: number;
};

export type ProgramStorageSymbol = {
	name: string;
	offset: number;
	byteCount: number;
	alignment: number;
};

export type ProgramRodataSymbol = ProgramStorageSymbol;
export type ProgramDataSymbol = ProgramStorageSymbol;
export type ProgramBssSymbol = ProgramStorageSymbol;

export type ProgramObjectDataSection = {
	bytes: Uint8Array;
	symbols: ProgramDataSymbol[];
};

export type ProgramObjectBssSection = {
	byteCount: number;
	symbols: ProgramBssSymbol[];
};

export type ProgramObjectSections = {
	text: {
		code: Uint8Array;
		protos: Proto[];
	};
	rodata: {
		constPool: ProgramConstant[];
		tableTemplates: ProgramTableTemplate[];
		moduleProtos: ProgramModuleProto[];
		staticModulePaths: string[];
		bytes: Uint8Array;
		symbols: ProgramRodataSymbol[];
	};
	data: ProgramObjectDataSection;
	bss: ProgramObjectBssSection;
};

/** A GETGL/SETGL word whose D names an object global slot until link time. */
export type ProgramGlobalSlotReloc = { wordIndex: number; kind: 'gl' | 'sys'; objectSlot: number };

export type ProgramLinkValueUnaryOperator =
	LuaUnaryOperator.Negate
	| LuaUnaryOperator.BitwiseNot;

export type ProgramLinkValueBinaryOperator =
	LuaBinaryOperator.BitwiseOr
	| LuaBinaryOperator.BitwiseXor
	| LuaBinaryOperator.BitwiseAnd
	| LuaBinaryOperator.ShiftLeft
	| LuaBinaryOperator.ShiftRight
	| LuaBinaryOperator.ArithmeticShiftLeft
	| LuaBinaryOperator.ArithmeticShiftRight
	| LuaBinaryOperator.Add
	| LuaBinaryOperator.Subtract
	| LuaBinaryOperator.Multiply
	| LuaBinaryOperator.Divide
	| LuaBinaryOperator.FloorDivide
	| LuaBinaryOperator.Modulus
	| LuaBinaryOperator.Exponent;

export type ProgramLinkValueExpression =
	| {
		kind: 'export';
		exportPath: string;
		value: NumberConstant;
		/** The extern that names the symbol, refused here if the link defines none. */
		range: LuaSourceRange;
	}
	| {
		kind: 'number';
		value: NumberConstant;
	}
	| {
		kind: 'unary';
		operator: ProgramLinkValueUnaryOperator;
		operand: ProgramLinkValueExpression;
		/** The authored operation, refused here if its operands do not allow it once linked. */
		range: LuaSourceRange;
	}
	| {
		kind: 'binary';
		operator: ProgramLinkValueBinaryOperator;
		left: ProgramLinkValueExpression;
		right: ProgramLinkValueExpression;
		range: LuaSourceRange;
	};

/** Link values the link itself defines: where the whole `.data` runs, where the ROM holds its initial contents,
 * and its size in words. They cover the program's data and that of every data object; the startup copies
 * that extent from ROM to RAM. No extern can name them. */
export const DATA_ADDRESS_LINK_VALUE = '.data';
export const DATA_LOAD_ADDRESS_LINK_VALUE = '.data.load';
export const DATA_WORD_COUNT_LINK_VALUE = '.data.words';

export type ProgramStorageAddress = {
	kind: 'bss_addr' | 'data_addr' | 'rodata_addr';
	/** Declaration identity within the selected section's symbol table. */
	symbolIndex: number;
	addend: number;
};

export type ProgramConstValueReloc =
	| (ProgramStorageAddress & { constIndex: number })
	| {
		constIndex: number;
		kind: 'link_value';
		modulePath: string;
		expression: ProgramLinkValueExpression;
	};

export type ProgramStorageReloc =
	| (ProgramStorageAddress & { section: '.data' | '.rodata'; byteOffset: number })
	| { kind: 'string'; byteOffset: number; constIndex: number }
	/** `range` is the authored initializer, refused here if it does not link to an integer. */
	| { kind: 'word'; section: '.data' | '.rodata'; byteOffset: number; modulePath: string; expression: ProgramLinkValueExpression; range: LuaSourceRange };

/** A converter's output: rodata and data with their named symbols and relocations, linked after the program's own.
 * An object file is this value as the binary serializer (`encodeBinary`) writes it. */
export type ProgramDataObject = {
	rodata: ProgramObjectDataSection;
	data: ProgramObjectDataSection;
	storageRelocs: ProgramStorageReloc[];
};

type ProgramObjectImageBase = {
	vectors: ProgramObjectVectorTable;
	sections: ProgramObjectSections;
};

type ProgramObjectLink = {
	globalSlotRelocs: ProgramGlobalSlotReloc[];
	constValueRelocs: ProgramConstValueReloc[];
	storageRelocs: ProgramStorageReloc[];
	symbols: ProgramRuntimeSymbols;
};

export type ProgramSystemObjectImage = ProgramObjectImageBase & {
	domain: 'system';
	link: ProgramObjectLink;
};

export type ProgramCartObjectImage = ProgramObjectImageBase & {
	domain: 'cart';
	link: ProgramObjectLink;
};

export type ProgramObjectImage =
	| ProgramSystemObjectImage
	| ProgramCartObjectImage;

export function encodeProgramObjectSections(
	program: Program,
	staticModulePaths: string[],
	data: ProgramObjectDataSection,
	bss: ProgramObjectBssSection,
	rodataBytes: Uint8Array,
	rodataSymbols: ProgramRodataSymbol[],
): ProgramObjectSections {
	return {
		text: { code: program.code, protos: program.protos },
		rodata: {
			constPool: program.constPool,
			tableTemplates: program.tableTemplates,
			moduleProtos: program.moduleProtos,
			staticModulePaths,
			bytes: rodataBytes,
			symbols: rodataSymbols,
		},
		data,
		bss,
	};
}
