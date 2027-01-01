import type { NumberConstant } from '../../number';
import type { LuaSourceUnit } from '../source_layout';
import type { LuaSourceLocations, LuaSyntaxSpan } from '../source_locations';
import type { LuaSyntaxError } from '../../errors';
import type { LuaTokenSequence } from '../token_sequence';
import type { LuaStatementSequence } from '../statement_sequence';

export type LuaSourcePosition = {
	readonly line: number;
	readonly column: number;
};

export type LuaSourceLocation = {
	readonly path: string;
} & LuaSourcePosition;

export type LuaSourceRange = {
	readonly path: string;
	readonly start: LuaSourcePosition;
	readonly end: LuaSourcePosition;
};

export const enum LuaSyntaxKind {
	Chunk,
	Block,
	AssignmentStatement,
	LocalAssignmentStatement,
	LocalFunctionStatement,
	GlobalDeclarationStatement,
	GlobalFunctionStatement,
	FunctionDeclarationStatement,
	ReturnStatement,
	BreakStatement,
	IfStatement,
	WhileStatement,
	RepeatStatement,
	ForNumericStatement,
	ForGenericStatement,
	DoStatement,
	AwaitInterruptStatement,
	StructDeclarationStatement,
	BssDeclarationStatement,
	DataDeclarationStatement,
	RodataDeclarationStatement,
	CallStatement,
	GotoStatement,
	LabelStatement,
	NumericLiteralExpression,
	StringLiteralExpression,
	BooleanLiteralExpression,
	NilLiteralExpression,
	VarargExpression,
	IdentifierExpression,
	TableConstructorExpression,
	FunctionExpression,
	BinaryExpression,
	UnaryExpression,
	CallExpression,
	MemberExpression,
	IndexExpression,
	SizeOfExpression,
	OffsetOfExpression,
	ErrorStatement,
	MissingIdentifier,
}

export type LuaNode = {
	readonly kind: LuaSyntaxKind;
	readonly span: LuaSyntaxSpan;
};

export type LuaStatement =
	| LuaAssignmentStatement
	| LuaLocalAssignmentStatement
	| LuaLocalFunctionStatement
	| LuaGlobalDeclarationStatement
	| LuaGlobalFunctionStatement
	| LuaFunctionDeclarationStatement
	| LuaReturnStatement
	| LuaBreakStatement
	| LuaIfStatement
	| LuaWhileStatement
	| LuaRepeatStatement
	| LuaForNumericStatement
	| LuaForGenericStatement
	| LuaDoStatement
	| LuaAwaitInterruptStatement
	| LuaStructDeclarationStatement
	| LuaBssDeclarationStatement
	| LuaDataDeclarationStatement
	| LuaRodataDeclarationStatement
	| LuaGotoStatement
	| LuaLabelStatement
	| LuaCallStatement
	| LuaErrorStatement;

export type LuaExpression =
	| LuaNumericLiteralExpression
	| LuaStringLiteralExpression
	| LuaBooleanLiteralExpression
	| LuaNilLiteralExpression
	| LuaVarargExpression
	| LuaIdentifierExpression
	| LuaTableConstructorExpression
	| LuaFunctionExpression
	| LuaBinaryExpression
	| LuaUnaryExpression
	| LuaCallExpression
	| LuaMemberExpression
	| LuaIndexExpression
	| LuaSizeOfExpression
	| LuaOffsetOfExpression;

/** Non-executable source consumed by recovery, including discarded nested units. */
export type LuaSkippedSyntax = {
	readonly span: LuaSyntaxSpan;
	readonly units: readonly LuaSourceUnit[];
};

export type LuaChunk = LuaNode & {
	readonly kind: LuaSyntaxKind.Chunk;
	/** One immutable source generation, retained with its syntax rather than a path cache. */
	readonly source: string;
	readonly locations: LuaSourceLocations;
	readonly tokens: LuaTokenSequence;
	readonly syntaxError: LuaSyntaxError | null;
	readonly constModule: boolean;
	readonly entryModule: boolean;
	readonly body: LuaStatementSequence;
	readonly skippedSyntax: readonly LuaSkippedSyntax[];
};

export type LuaBlock = LuaNode & {
	readonly kind: LuaSyntaxKind.Block;
	readonly startInclusive: number;
	readonly endExclusive: number;
	readonly body: LuaStatementSequence;
	readonly skippedSyntax: readonly LuaSkippedSyntax[];
};

export const enum LuaAssignmentOperator {
	Assign,
	AddAssign,
	SubtractAssign,
	MultiplyAssign,
	DivideAssign,
	ModulusAssign,
	ExponentAssign,
}

export type LuaAssignmentStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.AssignmentStatement;
	readonly left: ReadonlyArray<LuaAssignableExpression>;
	readonly right: ReadonlyArray<LuaExpression>;
	readonly operator: LuaAssignmentOperator;
};

/** `extern`: a BMSX extension, the address of the linker symbol of the local's name. */
export type LuaLocalAttribute = 'const' | 'close' | 'extern';

export type LuaLocalAssignmentStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.LocalAssignmentStatement;
	readonly names: ReadonlyArray<LuaIdentifierExpression>;
	readonly attributes: ReadonlyArray<LuaLocalAttribute | null>;
	readonly pointerTypeRefs: ReadonlyArray<LuaTypeReference | null>;
	readonly values: ReadonlyArray<LuaExpression>;
};

export type LuaLocalFunctionStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.LocalFunctionStatement;
	readonly name: LuaIdentifierExpression;
	readonly functionExpression: LuaFunctionExpression;
};

export type LuaGlobalAttribute = 'const';

/** Lua 5.5 `global [attrib] names [= values]` or the collective `global [attrib] *`.
 * Each name's attribute already merges its postfix attribute over the prefix one. */
export type LuaGlobalDeclarationStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.GlobalDeclarationStatement;
	readonly names: ReadonlyArray<LuaIdentifierExpression>;
	readonly attributes: ReadonlyArray<LuaGlobalAttribute | null>;
	readonly values: ReadonlyArray<LuaExpression>;
	/** Present for `global [attrib] *`, which declares every other free name. */
	readonly collective: { readonly attribute: LuaGlobalAttribute | null } | null;
};

export type LuaGlobalFunctionStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.GlobalFunctionStatement;
	readonly name: LuaIdentifierExpression;
	readonly functionExpression: LuaFunctionExpression;
};

export type LuaFunctionName = {
	readonly path: ReadonlyArray<LuaIdentifierExpression>;
	readonly method: LuaIdentifierExpression | null;
};

export type LuaFunctionDeclarationStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.FunctionDeclarationStatement;
	readonly name: LuaFunctionName;
	readonly functionExpression: LuaFunctionExpression;
};

export type LuaReturnStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.ReturnStatement;
	readonly expressions: ReadonlyArray<LuaExpression>;
};

export type LuaBreakStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.BreakStatement;
};

export type LuaIfClause = {
	readonly condition: LuaExpression | null;
	readonly block: LuaBlock;
};

export type LuaIfStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.IfStatement;
	readonly clauses: ReadonlyArray<LuaIfClause>;
};

export type LuaWhileStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.WhileStatement;
	readonly condition: LuaExpression;
	readonly block: LuaBlock;
};

export type LuaRepeatStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.RepeatStatement;
	readonly block: LuaBlock;
	readonly condition: LuaExpression;
};

export type LuaForNumericStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.ForNumericStatement;
	readonly variable: LuaIdentifierExpression;
	readonly start: LuaExpression;
	readonly limit: LuaExpression;
	readonly step: LuaExpression | null;
	readonly block: LuaBlock;
};

export type LuaForGenericStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.ForGenericStatement;
	readonly variables: ReadonlyArray<LuaIdentifierExpression>;
	readonly iterators: ReadonlyArray<LuaExpression>;
	readonly block: LuaBlock;
};

export type LuaDoStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.DoStatement;
	readonly block: LuaBlock;
};

export type LuaAwaitInterruptStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.AwaitInterruptStatement;
};

export type LuaTypeReference = {
	readonly name: LuaIdentifierExpression;
	readonly arrayLengths: ReadonlyArray<LuaExpression | null>;
	readonly span: LuaSyntaxSpan;
};

export type LuaStructFieldDeclaration = {
	readonly name: LuaIdentifierExpression;
	readonly typeRef: LuaTypeReference;
	readonly span: LuaSyntaxSpan;
};

export type LuaStructDeclarationStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.StructDeclarationStatement;
	readonly name: LuaIdentifierExpression;
	readonly fields: ReadonlyArray<LuaStructFieldDeclaration>;
};

export type LuaBssDeclarationStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.BssDeclarationStatement;
	readonly name: LuaIdentifierExpression;
	readonly typeRef: LuaTypeReference;
};

export type LuaDataDeclarationStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.DataDeclarationStatement;
	readonly name: LuaIdentifierExpression;
	readonly typeRef: LuaTypeReference;
	readonly initializer: LuaExpression;
};

export type LuaRodataDeclarationStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.RodataDeclarationStatement;
	readonly name: LuaIdentifierExpression;
	readonly typeRef: LuaTypeReference;
	readonly initializer: LuaExpression;
};

export type LuaCallStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.CallStatement;
	readonly expression: LuaCallExpression;
};

// Recovery parsing retains the expression that led into an invalid Lua
// statement. Strict parsing never produces this node.
export type LuaErrorStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.ErrorStatement;
	readonly expression: LuaExpression;
};

export type LuaGotoStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.GotoStatement;
	readonly label: string;
};

export type LuaLabelStatement = LuaNode & {
	readonly kind: LuaSyntaxKind.LabelStatement;
	readonly label: string;
};

export type LuaNumericLiteralExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.NumericLiteralExpression;
	readonly value: NumberConstant;
};

export type LuaStringLiteralExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.StringLiteralExpression;
	readonly value: string;
};

export type LuaBooleanLiteralExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.BooleanLiteralExpression;
	readonly value: boolean;
};

export type LuaNilLiteralExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.NilLiteralExpression;
};

export type LuaVarargExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.VarargExpression;
	readonly expandsResults: boolean;
};

export type LuaIdentifierExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.IdentifierExpression;
	readonly name: string;
};

export type LuaMissingIdentifier = LuaNode & {
	readonly kind: LuaSyntaxKind.MissingIdentifier;
	readonly name: '';
};

export const enum LuaTableFieldKind {
	Array,
	IdentifierKey,
	ExpressionKey,
}

export type LuaTableArrayField = {
	readonly kind: LuaTableFieldKind.Array;
	readonly value: LuaExpression;
	/** `repeat n value` in a static array initializer: the value, or the values listed in braces, n times. */
	readonly count?: LuaNumericLiteralExpression | LuaIdentifierExpression;
	readonly span: LuaSyntaxSpan;
};

export type LuaTableIdentifierField = {
	readonly kind: LuaTableFieldKind.IdentifierKey;
	readonly name: string;
	readonly value: LuaExpression;
	readonly span: LuaSyntaxSpan;
};

export type LuaTableExpressionField = {
	readonly kind: LuaTableFieldKind.ExpressionKey;
	readonly key: LuaExpression;
	readonly value: LuaExpression;
	readonly span: LuaSyntaxSpan;
};

/** Range covers all field tokens, including grouping/brackets, but not its separator or exterior trivia. */
export type LuaTableField = LuaTableArrayField | LuaTableIdentifierField | LuaTableExpressionField;

export type LuaTableConstructorExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.TableConstructorExpression;
	readonly fields: ReadonlyArray<LuaTableField>;
};

export type LuaFunctionExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.FunctionExpression;
	readonly parameters: ReadonlyArray<LuaIdentifierExpression>;
	readonly hasVararg: boolean;
	readonly body: LuaBlock;
};

export const enum LuaBinaryOperator {
	Or,
	And,
	Equal,
	NotEqual,
	LessThan,
	LessEqual,
	GreaterThan,
	GreaterEqual,
	BitwiseOr,
	BitwiseXor,
	BitwiseAnd,
	ShiftLeft,
	ShiftRight,
	ArithmeticShiftLeft,
	ArithmeticShiftRight,
	Concat,
	Add,
	Subtract,
	Multiply,
	Divide,
	FloorDivide,
	Modulus,
	Exponent,
}

export type LuaBinaryExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.BinaryExpression;
	readonly operator: LuaBinaryOperator;
	readonly left: LuaExpression;
	readonly right: LuaExpression;
};

export const enum LuaUnaryOperator {
	Negate,
	Not,
	Length,
	BitwiseNot,
	AddressOf,
	Dereference,
}

export type LuaUnaryExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.UnaryExpression;
	readonly operator: LuaUnaryOperator;
	readonly operand: LuaExpression;
};

export type LuaCallExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.CallExpression;
	readonly expandsResults: boolean;
	readonly callee: LuaExpression;
	readonly arguments: ReadonlyArray<LuaExpression>;
	readonly method: LuaIdentifierExpression | null;
	readonly argumentList: LuaCallArgumentList | null;
};

export type LuaCallArgumentList = {
	readonly span: LuaSyntaxSpan;
	/** UTF-16 offsets relative to span.unit. */
	readonly separators: ReadonlyArray<number>;
};

export const enum LuaMemberOperator {
	Dot,
	Arrow,
	Colon,
}

export type LuaMemberExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.MemberExpression;
	readonly base: LuaExpression;
	readonly member: LuaIdentifierExpression | LuaMissingIdentifier;
	readonly operator: LuaMemberOperator;
};

export type LuaIndexExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.IndexExpression;
	readonly base: LuaExpression;
	readonly index: LuaExpression;
};

export type LuaSizeOfExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.SizeOfExpression;
	readonly typeRef: LuaTypeReference;
};

export type LuaOffsetOfExpression = LuaNode & {
	readonly kind: LuaSyntaxKind.OffsetOfExpression;
	readonly typeName: LuaIdentifierExpression;
	readonly fieldPath: ReadonlyArray<LuaIdentifierExpression>;
};

export type LuaAssignableExpression = LuaIdentifierExpression | LuaMemberExpression | LuaIndexExpression | LuaUnaryExpression;

/** Syntactic result expansion; compiler binding/prototype knowledge can refine calls. */
export function isMultiReturnExpression(expression: LuaExpression): boolean {
	return (expression.kind === LuaSyntaxKind.CallExpression || expression.kind === LuaSyntaxKind.VarargExpression)
		&& expression.expandsResults;
}

// A lone const closure is bound before its body is compiled so it can recurse
// without the mutable predeclaration required by ordinary Lua locals.
export function isRecursiveConstClosureDeclaration(statement: LuaLocalAssignmentStatement): boolean {
	return statement.names.length === 1
		&& statement.attributes[0] === 'const'
		&& statement.values.length === 1
		&& statement.values[0].kind === LuaSyntaxKind.FunctionExpression;
}
