import { integerConstant } from '../../toolchain/ts/lua/number';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LuaLexer } from '../../toolchain/ts/lua/syntax/lexer';
import { LuaParser } from '../../toolchain/ts/lua/syntax/parser';
import { parseLuaChunkWithRecovery } from '../../toolchain/ts/lua/analysis/parse';
import { LuaSyntaxError } from '../../toolchain/ts/lua/errors';
import { LuaSyntaxKind, LuaBinaryOperator, LuaAssignmentOperator, LuaUnaryOperator, isMultiReturnExpression } from '../../toolchain/ts/lua/syntax/ast';
import type {
	LuaChunk,
	LuaCallStatement,
	LuaCallExpression,
	LuaFunctionDeclarationStatement,
	LuaIfStatement,
	LuaLocalAssignmentStatement,
	LuaNumericLiteralExpression,
	LuaForNumericStatement,
	LuaAssignmentStatement,
	LuaUnaryExpression,
	LuaBinaryExpression,
	LuaGotoStatement,
	LuaLabelStatement,
	LuaReturnStatement,
	LuaIdentifierExpression,
	LuaStringLiteralExpression,
	LuaTableConstructorExpression,
	LuaIndexExpression,
	LuaMemberExpression,
	LuaErrorStatement,
} from '../../toolchain/ts/lua/syntax/ast';

function parseChunk(source: string): LuaChunk {
	const lexer = new LuaLexer(source, 'path');
	const tokens = lexer.scanTokens();
	const parser = new LuaParser(tokens, 'path', source);
	return parser.parseChunk();
}

test('await interrupt is a statement, not two reserved names', () => {
	const chunk = parseChunk('local await, interrupt = f, g\nawait interrupt;\nawait(interrupt)\ninterrupt()');
	const wait = chunk.body.get(1)!;
	assert.equal(wait.kind, LuaSyntaxKind.AwaitInterruptStatement);
	assert.deepEqual(chunk.locations.range(wait.span), {
		path: 'path', start: { line: 2, column: 1 }, end: { line: 2, column: 16 },
	});
	assert.equal(chunk.body.get(2)!.kind, LuaSyntaxKind.CallStatement);
	assert.equal(chunk.body.get(3)!.kind, LuaSyntaxKind.CallStatement);
	assert.throws(() => parseChunk('await audio'), /Expected "interrupt" after "await"/);
	assert.throws(() => parseChunk('halt_until_irq'), LuaSyntaxError);
});

test('grouping adjusts call and vararg occurrences without hiding their syntax kind', () => {
	const chunk = parseChunk('return pair(), (pair()), ((pair())), ..., (...), (factory())()');
	const statement = chunk.body.get(0)! as LuaReturnStatement;
	assert.deepEqual(statement.expressions.map(isMultiReturnExpression), [true, false, false, true, false, true]);
	assert.deepEqual(statement.expressions.map(expression => expression.kind), [
		LuaSyntaxKind.CallExpression, LuaSyntaxKind.CallExpression, LuaSyntaxKind.CallExpression,
		LuaSyntaxKind.VarargExpression, LuaSyntaxKind.VarargExpression, LuaSyntaxKind.CallExpression,
	]);
	const outer = statement.expressions[5] as LuaCallExpression;
	assert.equal(isMultiReturnExpression(outer.callee), false);
});

test('parses local assignment with multiple values', () => {
	const path = parseChunk('local a, b = 1, 2');
	assert.equal(path.body.length, 1);
	const statement = path.body.get(0)!;
	assert.equal(statement.kind, LuaSyntaxKind.LocalAssignmentStatement);
	const localStatement = statement as LuaLocalAssignmentStatement;
	assert.equal(localStatement.names.length, 2);
	assert.equal(localStatement.names[0].name, 'a');
	assert.equal(localStatement.names[1].name, 'b');
	assert.equal(localStatement.values.length, 2);
	const firstValue = localStatement.values[0] as LuaNumericLiteralExpression;
	const secondValue = localStatement.values[1] as LuaNumericLiteralExpression;
	assert.deepEqual(firstValue.value, integerConstant(1));
	assert.deepEqual(secondValue.value, integerConstant(2));
});

test('parses function declaration with method name and parameters', () => {
	const path = parseChunk('function module.object:method(x, y, ...)\nreturn x + y\nend');
	assert.equal(path.body.length, 1);
	const statement = path.body.get(0)!;
	assert.equal(statement.kind, LuaSyntaxKind.FunctionDeclarationStatement);
	const functionStatement = statement as LuaFunctionDeclarationStatement;
	assert.deepEqual(functionStatement.name.path.map(identifier => identifier.name), ['module', 'object']);
	assert.equal(functionStatement.name.method?.name, 'method');
	assert.deepEqual(path.locations.range(functionStatement.name.path[1].span), {
		path: 'path',
		start: { line: 1, column: 17 },
		end: { line: 1, column: 22 },
	});
	assert.deepEqual(path.locations.range(functionStatement.name.method!.span), {
		path: 'path',
		start: { line: 1, column: 24 },
		end: { line: 1, column: 29 },
	});
	const funcExpr = functionStatement.functionExpression;
	assert.equal(funcExpr.parameters.length, 2);
	assert.equal(funcExpr.parameters[0].name, 'x');
	assert.equal(funcExpr.parameters[1].name, 'y');
	assert.equal(funcExpr.hasVararg, true);
	assert.equal(funcExpr.body.body.length, 1);
});

test('a local function declaration takes no attribute', () => {
	assert.throws(
		() => parseChunk('local function reload<init>() end'),
		/Expected "\(" after function keyword/,
	);
});

test('syntax errors after a CRLF line end are placed on the authored line', () => {
	assert.throws(
		() => parseChunk('local first = 1\r\nlocal second = )\r\nreturn first'),
		(error: unknown) => error instanceof LuaSyntaxError && error.line === 2 && error.column === 16,
	);
});

test('recovery preserves enclosing blocks and statements after an incomplete member access', () => {
	const source = [
		'local owner<const> = {}',
		'function owner:update()',
		'\tlocal retained<const> = 1',
		'\tself.',
		'\treturn retained',
		'end',
		'return owner',
	].join('\n');
	const parsed = parseLuaChunkWithRecovery(source, 'recovery.lua');
	assert.ok(parsed.syntaxError);
	assert.equal(parsed.syntaxError.line, 4);
	assert.equal(parsed.chunk?.body.length, 3);
	const method = parsed.chunk?.body.get(1)! as LuaFunctionDeclarationStatement;
	assert.equal(method.kind, LuaSyntaxKind.FunctionDeclarationStatement);
	assert.deepEqual(
		Array.from(method.functionExpression.body.body, statement => statement.kind),
		[
			LuaSyntaxKind.LocalAssignmentStatement,
			LuaSyntaxKind.ErrorStatement,
			LuaSyntaxKind.ReturnStatement,
		],
	);
	const errorStatement = method.functionExpression.body.body.get(1)! as LuaErrorStatement;
	const access = errorStatement.expression as LuaMemberExpression;
	assert.equal(access.kind, LuaSyntaxKind.MemberExpression);
	assert.equal(access.member.kind, LuaSyntaxKind.MissingIdentifier);
	assert.deepEqual(parsed.chunk.locations.range(access.member.span), {
		path: 'recovery.lua',
		start: { line: 4, column: 7 },
		end: { line: 4, column: 7 },
	});
	assert.equal(parsed.chunk?.body.get(2)!.kind, LuaSyntaxKind.ReturnStatement);
});

test('strict parsing still rejects an incomplete member access', () => {
	assert.throws(
		() => parseChunk('self.'),
		/Expected identifier after member access operator/,
	);
});

test('recovery retains an incomplete call and its authored argument-list syntax', () => {
	const parsed = parseLuaChunkWithRecovery('dispatch(target, ', 'incomplete_call.lua');
	assert.ok(parsed.syntaxError);
	assert.equal(parsed.chunk.body.length, 1);
	const statement = parsed.chunk.body.get(0)! as LuaCallStatement;
	assert.equal(statement.kind, LuaSyntaxKind.CallStatement);
	const call = statement.expression as LuaCallExpression;
	assert.equal(call.kind, LuaSyntaxKind.CallExpression);
	assert.equal(call.arguments.length, 1);
	assert.deepEqual({ range: parsed.chunk.locations.range(call.argumentList!.span),
		separators: call.argumentList!.separators.map(offset => parsed.chunk.locations.position(call.argumentList!.span.unit, offset)) }, {
		range: {
			path: 'incomplete_call.lua',
			start: { line: 1, column: 9 },
			end: { line: 1, column: 18 },
		},
		separators: [{ line: 1, column: 16 }],
	});
});

test('recovery does not consume a following statement as an incomplete call argument', () => {
	const source = [
		'dispatch(',
		'local retained<const> = 1',
	].join('\n');
	const parsed = parseLuaChunkWithRecovery(source, 'call_boundary.lua');
	assert.ok(parsed.syntaxError);
	assert.deepEqual(
		Array.from(parsed.chunk.body, statement => statement.kind),
		[LuaSyntaxKind.CallStatement, LuaSyntaxKind.LocalAssignmentStatement],
	);
	const call = (parsed.chunk.body.get(0)! as LuaCallStatement).expression as LuaCallExpression;
	assert.deepEqual(parsed.chunk.locations.range(call.argumentList!.span), {
		path: 'call_boundary.lua',
		start: { line: 1, column: 9 },
		end: { line: 1, column: 10 },
	});
});

test('call argument-list separators exclude commas owned by nested expressions', () => {
	const source = [
		'dispatch(',
		'\tfirst,',
		'\tnested(one, two),',
		'\t{ left, right },',
		'\tlast',
		')',
	].join('\n');
	const chunk = parseChunk(source);
	const statement = chunk.body.get(0)! as LuaCallStatement;
	const call = statement.expression as LuaCallExpression;
	assert.deepEqual(call.argumentList!.separators.map(offset => chunk.locations.position(call.argumentList!.span.unit, offset)), [
		{ line: 2, column: 7 },
		{ line: 3, column: 18 },
		{ line: 4, column: 17 },
	]);
	const nested = call.arguments[1] as LuaCallExpression;
	assert.deepEqual(nested.argumentList!.separators.map(offset => chunk.locations.position(nested.argumentList!.span.unit, offset)), [{ line: 3, column: 12 }]);
});

test('strict parsing still rejects incomplete call arguments', () => {
	assert.throws(
		() => parseChunk('dispatch(target, '),
		/Unexpected token/,
	);
});

test('parses if-elseif-else statement', () => {
	const source = `
if a then
	call()
elseif b then
	call_b()
else
	call_c()
end`;
	const path = parseChunk(source);
	assert.equal(path.body.length, 1);
	const statement = path.body.get(0)!;
	assert.equal(statement.kind, LuaSyntaxKind.IfStatement);
	const ifStatement = statement as LuaIfStatement;
	assert.equal(ifStatement.clauses.length, 3);
	assert.notEqual(ifStatement.clauses[0].condition, null);
	assert.notEqual(ifStatement.clauses[1].condition, null);
	assert.equal(ifStatement.clauses[2].condition, null);
});

test('parses numeric for loop', () => {
	const path = parseChunk('for i = 1, 10, 2 do sum = sum + i end');
	assert.equal(path.body.length, 1);
	const statement = path.body.get(0)!;
	assert.equal(statement.kind, LuaSyntaxKind.ForNumericStatement);
	const forStatement = statement as LuaForNumericStatement;
	assert.equal(forStatement.variable.name, 'i');
	const start = forStatement.start as LuaNumericLiteralExpression;
	const limit = forStatement.limit as LuaNumericLiteralExpression;
	assert.deepEqual(start.value, integerConstant(1));
	assert.deepEqual(limit.value, integerConstant(10));
	assert.notEqual(forStatement.step, null);
	assert.equal(forStatement.block.body.length, 1);
});

test('parses table assignment and preserves call statement', () => {
	const path = parseChunk('t[i] = t[i] + 1\nprint("updated")');
	assert.equal(path.body.length, 2);
	const assignment = path.body.get(0)!;
	assert.equal(assignment.kind, LuaSyntaxKind.AssignmentStatement);
	const assignmentStatement = assignment as LuaAssignmentStatement;
	assert.equal(assignmentStatement.left.length, 1);
	assert.equal(assignmentStatement.right.length, 1);
	assert.equal(assignmentStatement.operator, LuaAssignmentOperator.Assign);
	const callStatement = path.body.get(1)!;
	assert.equal(callStatement.kind, LuaSyntaxKind.CallStatement);
	const call = callStatement as LuaCallStatement;
	assert.equal(call.expression.kind, LuaSyntaxKind.CallExpression);
});

test('retains member identifier nodes with their authored range', () => {
	const path = parseChunk('local value = root.branch.leaf');
	const statement = path.body.get(0)! as LuaLocalAssignmentStatement;
	const leaf = statement.values[0] as LuaMemberExpression;
	const branch = leaf.base as LuaMemberExpression;
	assert.equal(branch.member.name, 'branch');
	assert.deepEqual(path.locations.range(branch.member.span), {
		path: 'path',
		start: { line: 1, column: 20 },
		end: { line: 1, column: 25 },
	});
	assert.equal(leaf.member.name, 'leaf');
	assert.deepEqual(path.locations.range(leaf.member.span), {
		path: 'path',
		start: { line: 1, column: 27 },
		end: { line: 1, column: 30 },
	});
});

test('parses augmented assignment statement', () => {
	const path = parseChunk('value += 1');
	assert.equal(path.body.length, 1);
	const statement = path.body.get(0)! as LuaAssignmentStatement;
	assert.equal(statement.kind, LuaSyntaxKind.AssignmentStatement);
	assert.equal(statement.left.length, 1);
	assert.equal(statement.right.length, 1);
	assert.equal(statement.operator, LuaAssignmentOperator.AddAssign);
});

test('parses unary minus with exponent precedence', () => {
	const path = parseChunk('local value = -2 ^ 2');
	const statement = path.body.get(0)! as LuaLocalAssignmentStatement;
	assert.equal(statement.values.length, 1);
	const unary = statement.values[0] as LuaUnaryExpression;
	assert.equal(unary.kind, LuaSyntaxKind.UnaryExpression);
	const binary = unary.operand as LuaBinaryExpression;
	assert.equal(binary.operator, LuaBinaryOperator.Exponent);
	const base = binary.left as LuaNumericLiteralExpression;
	const exponent = binary.right as LuaNumericLiteralExpression;
	assert.deepEqual(base.value, integerConstant(2));
	assert.deepEqual(exponent.value, integerConstant(2));
});

test('parses goto and label statements', () => {
	const path = parseChunk('::loop::\ngoto loop');
	assert.equal(path.body.length, 2);
	const label = path.body.get(0)! as LuaLabelStatement;
	assert.equal(label.kind, LuaSyntaxKind.LabelStatement);
	assert.equal(label.label, 'loop');
	const gotoStatement = path.body.get(1)! as LuaGotoStatement;
	assert.equal(gotoStatement.kind, LuaSyntaxKind.GotoStatement);
	assert.equal(gotoStatement.label, 'loop');
});

test('parses floor division operator', () => {
	const path = parseChunk('return a // b');
	assert.equal(path.body.length, 1);
	const statement = path.body.get(0)! as LuaReturnStatement;
	assert.equal(statement.kind, LuaSyntaxKind.ReturnStatement);
	assert.equal(statement.expressions.length, 1);
	const binary = statement.expressions[0] as LuaBinaryExpression;
	assert.equal(binary.operator, LuaBinaryOperator.FloorDivide);
});

test('parses bitwise operator precedence', () => {
	const path = parseChunk('return a | b ~ c & d');
	const statement = path.body.get(0)! as LuaReturnStatement;
	const root = statement.expressions[0] as LuaBinaryExpression;
	assert.equal(root.operator, LuaBinaryOperator.BitwiseOr);
	const left = root.left as LuaIdentifierExpression;
	assert.equal(left.name, 'a');
	const xorExpression = root.right as LuaBinaryExpression;
	assert.equal(xorExpression.operator, LuaBinaryOperator.BitwiseXor);
	const andExpression = xorExpression.right as LuaBinaryExpression;
	assert.equal(andExpression.operator, LuaBinaryOperator.BitwiseAnd);
});

test('parses shift operators as left associative', () => {
	const path = parseChunk('return a << b >> c');
	const statement = path.body.get(0)! as LuaReturnStatement;
	const root = statement.expressions[0] as LuaBinaryExpression;
	assert.equal(root.operator, LuaBinaryOperator.ShiftRight);
	const left = root.left as LuaBinaryExpression;
	assert.equal(left.operator, LuaBinaryOperator.ShiftLeft);
});

test('parses unary bitwise not', () => {
	const path = parseChunk('return ~value');
	const statement = path.body.get(0)! as LuaReturnStatement;
	const unary = statement.expressions[0] as LuaUnaryExpression;
	assert.equal(unary.operator, LuaUnaryOperator.BitwiseNot);
});

test('parses pointer local types while preserving unary ampersand', () => {
	const path = parseChunk('local view<const>: *tri[count] = base\nreturn &view[0]');
	const localStatement = path.body.get(0)! as LuaLocalAssignmentStatement;
	const pointerTypeRef = localStatement.pointerTypeRefs[0];
	assert.notEqual(pointerTypeRef, null);
	assert.equal(pointerTypeRef!.name.name, 'tri');
	assert.equal((pointerTypeRef!.arrayLengths[0] as LuaIdentifierExpression).name, 'count');
	assert.equal((localStatement.values[0] as LuaIdentifierExpression).name, 'base');

	const returnStatement = path.body.get(1)! as LuaReturnStatement;
	const addressOf = returnStatement.expressions[0] as LuaUnaryExpression;
	assert.equal(addressOf.kind, LuaSyntaxKind.UnaryExpression);
	assert.equal(addressOf.operator, LuaUnaryOperator.AddressOf);
	assert.equal(addressOf.operand.kind, LuaSyntaxKind.IndexExpression);
});

test('parses paren-less single string argument calls', () => {
	const simpleChunk = parseChunk('f "x"');
	const simpleCall = simpleChunk.body.get(0)! as LuaCallStatement;
	const simpleExpression = simpleCall.expression as LuaCallExpression;
	assert.equal(simpleExpression.method, null);
	assert.equal((simpleExpression.arguments[0] as LuaStringLiteralExpression).value, 'x');

	const singleQuoteChunk = parseChunk("f 'x'");
	const singleQuoteCall = singleQuoteChunk.body.get(0)! as LuaCallStatement;
	const singleQuoteExpression = singleQuoteCall.expression as LuaCallExpression;
	assert.equal((singleQuoteExpression.arguments[0] as LuaStringLiteralExpression).value, 'x');

	const longStringChunk = parseChunk('f [[multi line]]');
	const longStringCall = longStringChunk.body.get(0)! as LuaCallStatement;
	const longStringExpression = longStringCall.expression as LuaCallExpression;
	assert.equal((longStringExpression.arguments[0] as LuaStringLiteralExpression).value, 'multi line');

	const methodChunk = parseChunk('obj:method "arg"');
	const methodCall = methodChunk.body.get(0)! as LuaCallStatement;
	const methodExpression = methodCall.expression as LuaCallExpression;
	assert.equal(methodExpression.method?.name, 'method');
	assert.deepEqual(methodChunk.locations.range(methodExpression.method!.span), {
		path: 'path',
		start: { line: 1, column: 5 },
		end: { line: 1, column: 10 },
	});
	assert.equal((methodExpression.callee as LuaIdentifierExpression).name, 'obj');
	assert.equal((methodExpression.arguments[0] as LuaStringLiteralExpression).value, 'arg');

	const chainedChunk = parseChunk('(f())[1] "x"');
	const chainedCall = chainedChunk.body.get(0)! as LuaCallStatement;
	const chainedExpression = chainedCall.expression as LuaCallExpression;
	assert.equal((chainedExpression.arguments[0] as LuaStringLiteralExpression).value, 'x');
	const calleeIndex = chainedExpression.callee as LuaIndexExpression;
	const indexedBase = calleeIndex.base as LuaCallExpression;
	assert.equal(indexedBase.arguments.length, 0);
});

test('parses paren-less table constructor arguments', () => {
	const path = parseChunk(`f { 1, 2, 3 }
obj:method { key = "value" }`);
	assert.equal(path.body.length, 2);

	const firstCall = path.body.get(0)! as LuaCallStatement;
	const firstExpression = firstCall.expression as LuaCallExpression;
	const tableArg = firstExpression.arguments[0] as LuaTableConstructorExpression;
	assert.equal(tableArg.fields.length, 3);

	const methodCall = path.body.get(1)! as LuaCallStatement;
	const methodExpression = methodCall.expression as LuaCallExpression;
	assert.equal(methodExpression.method?.name, 'method');
	const methodTableArg = methodExpression.arguments[0] as LuaTableConstructorExpression;
	assert.equal(methodTableArg.fields.length, 1);
});

test('rejects invalid paren-less call arguments', () => {
	assert.throws(() => parseChunk('f 1'));
	assert.throws(() => parseChunk('f x'));
	const path = parseChunk("return f 'a' .. 'b'");
	const statement = path.body.get(0)! as LuaReturnStatement;
	const binary = statement.expressions[0] as LuaBinaryExpression;
	assert.equal(binary.operator, LuaBinaryOperator.Concat);
	const callLeft = binary.left as LuaCallExpression;
	assert.equal((callLeft.arguments[0] as LuaStringLiteralExpression).value, 'a');
	const right = binary.right as LuaStringLiteralExpression;
	assert.equal(right.value, 'b');
});
