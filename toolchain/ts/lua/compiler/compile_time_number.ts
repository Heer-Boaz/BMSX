import { integerConstant, evaluateNumberBinary, evaluateNumberUnary, type NumberConstant } from '../number';
import { compileError } from '../errors';
import { LuaBinaryOperator } from '../syntax/ast';
import type {
	ProgramLinkValueBinaryOperator,
	ProgramLinkValueExpression,
} from './program_object';

export function resolveCompileTimeNumberBinaryOperator(
	operator: LuaBinaryOperator,
): ProgramLinkValueBinaryOperator | undefined {
	switch (operator) {
		case LuaBinaryOperator.BitwiseOr:
		case LuaBinaryOperator.BitwiseXor:
		case LuaBinaryOperator.BitwiseAnd:
		case LuaBinaryOperator.ShiftLeft:
		case LuaBinaryOperator.ShiftRight:
		case LuaBinaryOperator.ArithmeticShiftLeft:
		case LuaBinaryOperator.ArithmeticShiftRight:
		case LuaBinaryOperator.Add:
		case LuaBinaryOperator.Subtract:
		case LuaBinaryOperator.Multiply:
		case LuaBinaryOperator.Divide:
		case LuaBinaryOperator.FloorDivide:
		case LuaBinaryOperator.Modulus:
		case LuaBinaryOperator.Exponent:
			return operator;
		default:
			return;
	}
}

export function evaluateProgramLinkValueExpression(
	expression: ProgramLinkValueExpression,
	values?: ReadonlyMap<string, number>,
): NumberConstant {
	switch (expression.kind) {
		case 'export':
			if (values === undefined) return expression.value;
			const address = values.get(expression.exportPath);
			if (address === undefined) throw compileError('link-value', `Nothing in the link defines extern '${expression.exportPath}'.`, expression.range);
			return integerConstant(address);
		case 'number':
			return expression.value;
	}
	const value = expression.kind === 'unary'
		? evaluateNumberUnary(expression.operator, evaluateProgramLinkValueExpression(expression.operand, values))
		: evaluateNumberBinary(expression.operator,
			evaluateProgramLinkValueExpression(expression.left, values),
			evaluateProgramLinkValueExpression(expression.right, values));
	if (value === undefined) throw compileError('link-value', 'This operation has no result for the linked values.', expression.range);
	return value;
}
