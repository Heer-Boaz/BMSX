import { Bc } from '../../../machine/ts/spec/blua32/bytecode';
// Names follow the enum order of opcode.ts (the compiler's operations).
export const OPCODE_NAMES: ReadonlyArray<string> = [
	'MOV',
	'LOADK',
	'LOADNIL',
	'LOAD_MEM_D',
	'TBC',
	'KBOOL',
	'SETLIST',
	'ITERN',
	'KSMI',
	'STORE_MEM_D',
	'ISNEXT',
	'GETT',
	'SETT',
	'NEWT',
	'ADD',
	'SUB',
	'MUL',
	'DIV',
	'MOD',
	'FLOORDIV',
	'POW',
	'BAND',
	'BOR',
	'BXOR',
	'SHL',
	'SHR',
	'CONCAT',
	'CONCATN',
	'UNM',
	'NOT',
	'LEN',
	'BNOT',
	'EQ',
	'LT',
	'LE',
	'MFC0',
	'MTC0',
	'JMP',
	'JMPIF',
	'JMPIFNOT',
	'CLOSURE',
	'GETUP',
	'SETUP',
	'VARARG',
	'CALL',
	'RET',
	'STORE_MEM_WORDS',
	'RFE',
	'LOADKR',
	'FORPREP',
	'FORLOOP',
	'GETGL',
	'SETGL',
	'GETI',
	'SETI',
	'GETFIELD',
	'SETFIELD',
	'SELF',
	'HALT',
	'TDUP',
	'ERRNNIL',
	'ITERL',
	'ABS', 'FLOOR', 'CEIL', 'ROUND', 'CALLT', 'UCLO',
];

/** The reporting category of a bytecode, by its group in the Bc order. */
export function bcCategory(bc: number): string {
	if (bc <= Bc.ISF) return 'comparison';
	if (bc === Bc.MOV) return 'load/move';
	if (bc === Bc.NOT) return 'logical';
	if (bc === Bc.LEN) return 'length';
	if (bc === Bc.BNOT || (bc >= Bc.BAND && bc <= Bc.SHR)) return 'bitwise';
	if (bc <= Bc.POW) return 'arithmetic';
	if (bc === Bc.CAT) return 'string concat';
	if (bc <= Bc.KNIL) return 'load/move';
	if (bc <= Bc.USETP) return 'upvalue';
	if (bc === Bc.UCLO) return 'branch/jump';
	if (bc === Bc.FNEW) return 'closure creation';
	if (bc <= Bc.TDUP) return 'table creation';
	if (bc <= Bc.TSETM) return 'table get/set';
	if (bc === Bc.VARG) return 'vararg';
	if (bc === Bc.ISNEXT) return 'branch/jump';
	if (bc <= Bc.RET1) return 'call/return';
	if (bc <= Bc.JMP) return 'branch/jump';
	if (bc <= Bc.FUNCV) return 'call/return';
	if (bc <= Bc.ERRNNIL) return 'system control';
	if (bc <= Bc.SETSGL) return 'global/sys access';
	if (bc <= Bc.MOVIS) return 'load/move';
	if (bc <= Bc.ROUND) return 'arithmetic';
	if (bc <= Bc.STWORDS) return 'memory I/O';
	return bc === Bc.HALT ? 'sleep/halt' : 'system control';
}
