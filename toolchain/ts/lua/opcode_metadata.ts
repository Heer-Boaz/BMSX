// Names follow the enum order of bytecode.ts (the executed words).
export const BC_NAMES: ReadonlyArray<string> = [
	'ISLT', 'ISGE', 'ISLE', 'ISGT', 'ISEQV', 'ISNEV', 'ISEQS', 'ISNES',
	'ISEQN', 'ISNEN', 'ISEQP', 'ISNEP', 'ISTC', 'ISFC', 'IST', 'ISF',
	'MOV', 'NOT', 'UNM', 'LEN', 'BNOT', 'ADDVN', 'SUBVN', 'MULVN',
	'DIVVN', 'MODVN', 'IDIVVN', 'ADDNV', 'SUBNV', 'MULNV', 'DIVNV', 'MODNV',
	'IDIVNV', 'ADDVV', 'SUBVV', 'MULVV', 'DIVVV', 'MODVV', 'IDIVVV', 'POW',
	'BAND', 'BOR', 'BXOR', 'SHL', 'SHR', 'SAL', 'SAR', 'SHLI', 'SHRI',
	'SALI', 'SARI', 'IDIVP2', 'CAT', 'KSTR', 'KSHORT',
	'KNUM', 'KPRI', 'KNIL', 'UGET', 'USETV', 'USETS', 'USETN', 'USETP',
	'UCLO', 'FNEW', 'TNEW', 'TDUP', 'TGETV', 'TGETS', 'TGETB', 'TSETV',
	'TSETS', 'TSETB', 'TSETM', 'CALLM', 'CALL', 'CALLMT', 'CALLT', 'ITERN',
	'VARG', 'ISNEXT', 'RETM', 'RET', 'RET0', 'RET1', 'FORI', 'FORL',
	'ITERL', 'JMP', 'FUNCF', 'FUNCV', 'TBC', 'ERRNNIL', 'GETGL', 'SETGL',
	'GETSGL', 'SETSGL', 'MOVIS', 'LDW', 'LDU8', 'LDU16', 'LDU32', 'LDF32',
	'LDF64', 'LDI8', 'LDI16', 'STW', 'STU8', 'STU16', 'STU32', 'STF32',
	'STF64', 'STWORDS', 'MFC0', 'MTC0', 'RFE', 'HALT',
];
