import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLuaFileSemanticData } from '../../toolchain/ts/lua/semantic/model';
import { collectLuaSourceEvaluation } from '../../toolchain/ts/lua/semantic/source_evaluation';
import { LuaSyntaxKind } from '../../toolchain/ts/lua/syntax/ast';

test('source evaluation includes eager reads/operations, not a referenced initializer or a callback body', () => {
	const source = `local alias<const> = make_elsewhere()
return { alias, build(value), object.field, object[key], left + right,
 function() return deferred(captured) end, condition and maybe(), ... }`;
	const file = buildLuaFileSemanticData(source, 'evaluation.lua');
	const statement = file.chunk.body.get(1)!;
	assert.ok(statement.kind === LuaSyntaxKind.ReturnStatement);
	const evaluation = collectLuaSourceEvaluation(file, statement.expressions[0]);
	assert.deepEqual(evaluation.filter(item => item.kind === 'call').map(item => {
		assert.ok(item.expression.kind === LuaSyntaxKind.CallExpression && item.expression.callee.kind === LuaSyntaxKind.IdentifierExpression);
		return item.expression.callee.name;
	}), ['build', 'maybe']);
	assert.deepEqual(evaluation.filter(item => item.kind === 'read').map(item => {
		assert.ok(item.expression.kind === LuaSyntaxKind.IdentifierExpression);
		return item.expression.name;
	}), ['alias', 'build', 'value', 'object', 'object', 'key', 'left', 'right', 'condition', 'maybe']);
	assert.equal(evaluation.filter(item => item.kind === 'access').length, 2);
	assert.equal(evaluation.filter(item => item.kind === 'operation').length, 2);
	assert.equal(evaluation.filter(item => item.kind === 'vararg').length, 1);
});
