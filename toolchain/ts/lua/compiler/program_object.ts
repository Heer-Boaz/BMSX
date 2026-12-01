import type { NumberConstant } from '../number';
import type { ProgramRecordType } from './record_types';
import type { ProgramSignature } from './signature';
import type {
	Program,
	ProgramConstant,
	ProgramFunctionSymbol,
	ProgramModuleExport,
	ProgramModuleProto,
	ProgramRuntimeSymbols,
	Proto,
} from './program';
import type { LuaBinaryOperator, LuaUnaryOperator } from '../syntax/ast';

export type ProgramObjectVectorTable = {
	resetProtoIndex: number;
	sectionInitProtoIndex: number;
	irqProtoIndex: number;
	exceptionProtoIndex: number;
	initProtoIndex: number | null;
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
		signatures: readonly ProgramSignature[];
		signatureImports: readonly ProgramSignature[];
		recordTypes: readonly ProgramRecordType[];
		recordImports: readonly ProgramRecordType[];
		constPool: ProgramConstant[];
		moduleProtos: ProgramModuleProto[];
		moduleExports: ProgramModuleExport[];
		staticModulePaths: string[];
		bytes: Uint8Array;
		symbols: ProgramRodataSymbol[];
	};
	data: ProgramObjectDataSection;
	bss: ProgramObjectBssSection;
};

export type ProgramImageConstReloc = { wordIndex: number; kind: 'jump'; protoIndex: number; wide: boolean };

export type ProgramCodeFunctionTarget =
	| ({ kind: 'export_proto' } & ProgramFunctionSymbol)
	| { kind: 'proto'; protoIndex: number }
	| { kind: 'bios_function'; importIndex: number }
	| { kind: 'module_init'; symbol: string };

export type ProgramLinkValueUnaryOperator =
	LuaUnaryOperator.Negate
	| LuaUnaryOperator.BitwiseNot;

export type ProgramLinkValueBinaryOperator =
	LuaBinaryOperator.BitwiseOr
	| LuaBinaryOperator.BitwiseXor
	| LuaBinaryOperator.BitwiseAnd
	| LuaBinaryOperator.ShiftLeft
	| LuaBinaryOperator.ShiftRight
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
	}
	| {
		kind: 'number';
		value: NumberConstant;
	}
	| {
		kind: 'unary';
		operator: ProgramLinkValueUnaryOperator;
		operand: ProgramLinkValueExpression;
	}
	| {
		kind: 'binary';
		operator: ProgramLinkValueBinaryOperator;
		left: ProgramLinkValueExpression;
		right: ProgramLinkValueExpression;
	};

export type ProgramConstValueReloc =
	| { constIndex: number; kind: 'signature_addr'; name: string }
	| { constIndex: number; kind: 'record_type_addr'; name: string }
	| { constIndex: number; kind: 'global_slot'; system: boolean; objectSlot: number }
	| { constIndex: number; kind: 'function_addr'; protoIndex: number }
	| { constIndex: number; kind: 'text_addr'; protoIndex: number }
	| { constIndex: number; kind: 'code_function'; target: ProgramCodeFunctionTarget }
	| {
		constIndex: number;
		kind: 'bss_addr' | 'data_addr' | 'data_lma_addr' | 'rodata_addr';
		/** Declaration identity within the selected section's symbol table. */
		symbolIndex: number;
		addend: number;
	}
	| {
		constIndex: number;
		kind: 'link_value';
		modulePath: string;
		expression: ProgramLinkValueExpression;
		tagConstIndex?: number;
	};

export type ProgramRodataConstReloc = {
	byteOffset: number;
	constIndex: number;
};

type ProgramObjectImageBase = {
	vectors: ProgramObjectVectorTable;
	sections: ProgramObjectSections;
};

type ProgramObjectLink = {
	constRelocs: ProgramImageConstReloc[];
	constValueRelocs: ProgramConstValueReloc[];
	rodataConstRelocs: ProgramRodataConstReloc[];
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
	recordTypes: readonly ProgramRecordType[],
	recordImports: readonly ProgramRecordType[],
	signatures: readonly ProgramSignature[],
	signatureImports: readonly ProgramSignature[],
): ProgramObjectSections {
	return {
		text: { code: program.code, protos: program.protos },
		rodata: {
			signatures,
			signatureImports,
			recordTypes,
			recordImports,
			constPool: program.constPool,
			moduleProtos: program.moduleProtos,
			moduleExports: program.moduleExports,
			staticModulePaths,
			bytes: rodataBytes,
			symbols: rodataSymbols,
		},
		data,
		bss,
	};
}
