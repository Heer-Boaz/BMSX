import type { LuaStatementSequence } from '../../../../../../toolchain/ts/lua/syntax/statement_sequence';
import { LuaAssignmentOperator as AssignmentOperator, type LuaAssignmentStatement as AssignmentStatement, LuaBinaryOperator as BinaryOperator, type LuaCallExpression as CallExpression, type LuaExpression as Expression, LuaSyntaxKind as SyntaxKind } from '../../../../../../toolchain/ts/lua/syntax/ast';
import { type CartLintContext } from '../../../../lua_rule';
import { lintFsmForbiddenLegacyFieldsInTable } from '../../fsm_forbidden_legacy_fields_pattern';
import { lintFsmProcessInputPollingTransitionPatternInTable } from '../../fsm_process_input_polling_transition_pattern';
import { lintFsmRunChecksInputTransitionPatternInTable } from '../../fsm_run_checks_input_transition_pattern';
import { lintFsmTickCounterTransitionPatternInTable } from '../../fsm_tick_counter_transition_pattern';
import { getSelfAssignedPropertyNameFromTarget, isSelfPropertyReferenceByName } from './self_properties';
import { CART_MODULE_CALL_FSM_REGISTER, type CartModuleCallKind } from './types';

export function hasTransitionReturnInStatements(statements: LuaStatementSequence): boolean {
	for (const cursor = statements.cursor(); cursor.statement !== undefined; cursor.advance()) {
		const statement = cursor.statement;
		switch (statement.kind) {
			case SyntaxKind.ReturnStatement:
				for (const expression of statement.expressions) {
					if (expression.kind === SyntaxKind.StringLiteralExpression && expression.value.startsWith('/')) {
						return true;
					}
				}
				break;
			case SyntaxKind.IfStatement:
				for (const clause of statement.clauses) {
					if (hasTransitionReturnInStatements(clause.block.body)) {
						return true;
					}
				}
				break;
			case SyntaxKind.WhileStatement:
				if (hasTransitionReturnInStatements(statement.block.body)) {
					return true;
				}
				break;
			case SyntaxKind.RepeatStatement:
				if (hasTransitionReturnInStatements(statement.block.body)) {
					return true;
				}
				break;
			case SyntaxKind.ForNumericStatement:
				if (hasTransitionReturnInStatements(statement.block.body)) {
					return true;
				}
				break;
			case SyntaxKind.ForGenericStatement:
				if (hasTransitionReturnInStatements(statement.block.body)) {
					return true;
				}
				break;
			case SyntaxKind.DoStatement:
				if (hasTransitionReturnInStatements(statement.block.body)) {
					return true;
				}
				break;
			default:
				break;
		}
	}
	return false;
}

export const FSM_STATE_HANDLER_MAP_KEYS = new Set<string>([
	'on',
	'listen',
	'input_event_handlers',
	'events_once',
]);

export function lintFsmForbiddenLegacyFieldsPattern(
	expression: CallExpression,
	callKind: CartModuleCallKind | undefined,
	lint: CartLintContext,
): void {
	if (callKind !== CART_MODULE_CALL_FSM_REGISTER) {
		return;
	}
	const definition = expression.arguments[1];
	if (!definition) {
		return;
	}
	lintFsmForbiddenLegacyFieldsInTable(definition, lint);
}

export function lintFsmProcessInputPollingTransitionPattern(
	expression: CallExpression,
	callKind: CartModuleCallKind | undefined,
	lint: CartLintContext,
): void {
	if (callKind !== CART_MODULE_CALL_FSM_REGISTER) {
		return;
	}
	const definition = expression.arguments[1];
	if (!definition) {
		return;
	}
	lintFsmProcessInputPollingTransitionPatternInTable(definition, lint);
}

export function lintFsmRunChecksInputTransitionPattern(
	expression: CallExpression,
	callKind: CartModuleCallKind | undefined,
	lint: CartLintContext,
): void {
	if (callKind !== CART_MODULE_CALL_FSM_REGISTER) {
		return;
	}
	const definition = expression.arguments[1];
	if (!definition) {
		return;
	}
	lintFsmRunChecksInputTransitionPatternInTable(definition, lint);
}

export function findTickCounterMutationInAssignment(statement: AssignmentStatement): Expression | undefined {
	if (statement.operator !== AssignmentOperator.Assign) {
		return undefined;
	}
	for (let index = 0; index < statement.left.length && index < statement.right.length; index += 1) {
		const target = statement.left[index];
		const propertyName = getSelfAssignedPropertyNameFromTarget(target);
		if (!propertyName) {
			continue;
		}
		const right = statement.right[index];
		if (right.kind !== SyntaxKind.BinaryExpression) {
			continue;
		}
		if (right.operator !== BinaryOperator.Add && right.operator !== BinaryOperator.Subtract) {
			continue;
		}
		const leftHasCounter = isSelfPropertyReferenceByName(right.left, propertyName);
		const rightHasCounter = isSelfPropertyReferenceByName(right.right, propertyName);
		if (!leftHasCounter && !rightHasCounter) {
			continue;
		}
		if (leftHasCounter && rightHasCounter) {
			continue;
		}
		if (!leftHasCounter && rightHasCounter && right.operator !== BinaryOperator.Add) {
			continue;
		}
		return right;
	}
	return undefined;
}

export function findTickCounterMutationInStatements(statements: LuaStatementSequence): Expression | undefined {
	for (const cursor = statements.cursor(); cursor.statement !== undefined; cursor.advance()) {
		const statement = cursor.statement;
		switch (statement.kind) {
			case SyntaxKind.AssignmentStatement: {
				const found = findTickCounterMutationInAssignment(statement);
				if (found) {
					return found;
				}
				break;
			}
			case SyntaxKind.IfStatement:
				for (const clause of statement.clauses) {
					const found = findTickCounterMutationInStatements(clause.block.body);
					if (found) {
						return found;
					}
				}
				break;
			case SyntaxKind.WhileStatement: {
				const found = findTickCounterMutationInStatements(statement.block.body);
				if (found) {
					return found;
				}
				break;
			}
			case SyntaxKind.RepeatStatement: {
				const found = findTickCounterMutationInStatements(statement.block.body);
				if (found) {
					return found;
				}
				break;
			}
			case SyntaxKind.ForNumericStatement: {
				const found = findTickCounterMutationInStatements(statement.block.body);
				if (found) {
					return found;
				}
				break;
			}
			case SyntaxKind.ForGenericStatement: {
				const found = findTickCounterMutationInStatements(statement.block.body);
				if (found) {
					return found;
				}
				break;
			}
			case SyntaxKind.DoStatement: {
				const found = findTickCounterMutationInStatements(statement.block.body);
				if (found) {
					return found;
				}
				break;
			}
			default:
				break;
		}
	}
	return undefined;
}

export function lintFsmTickCounterTransitionPattern(
	expression: CallExpression,
	callKind: CartModuleCallKind | undefined,
	lint: CartLintContext,
): void {
	if (callKind !== CART_MODULE_CALL_FSM_REGISTER) {
		return;
	}
	const definition = expression.arguments[1];
	if (!definition) {
		return;
	}
	lintFsmTickCounterTransitionPatternInTable(definition, lint);
}
