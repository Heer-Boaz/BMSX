import { getLuaJumpBindings } from './jumps';
import type { LuaStatementSequence } from '../syntax/statement_sequence';
import { walkLuaAst, type LuaAstNode } from '../syntax/ast/traversal';
import {
	LuaBinaryOperator,
	LuaSyntaxKind,
	LuaUnaryOperator,
	type LuaExpression,
	type LuaLabelStatement,
	type LuaStatement,
} from '../syntax/ast';

export const enum LuaCompletion {
	None = 0,
	Fallthrough = 1,
	Unresolved = 2,
}

const RETURN = 0;
const END = 1;

const enum Condition {
	False = 1,
	True = 2,
	Both = False | True,
}

/** Source continuations, not VM blocks or an evaluator. Scratch storage is reused per body. */
export class LuaCompletionAnalysis {
	private points: Map<LuaAstNode, number> | undefined;

	public static sourceFlow(body: LuaStatementSequence): LuaSourceControlFlow {
		const points = new Map<LuaAstNode, number>();
		const analysis = new LuaCompletionAnalysis();
		analysis.points = points;
		const entry = analysis.buildBody(body);
		return new LuaSourceControlFlow(points, entry, analysis.left, analysis.right,
			analysis.completion === LuaCompletion.None);
	}
	private readonly left: number[] = [RETURN, END];
	private readonly right: number[] = [RETURN, END];
	private readonly seen: number[] = [];
	private readonly work: number[] = [];
	private readonly labels = new Map<LuaLabelStatement, number>();
	private body!: LuaStatementSequence;
	private nodeCount = 2;
	private generation = 0;
	private completion = LuaCompletion.None;

	public analyze(body: LuaStatementSequence): LuaCompletion {
		this.nodeCount = 2;
		this.generation += 1;
		this.completion = LuaCompletion.None;
		const entry = this.buildBody(body);
		if (entry === RETURN) return this.completion;
		if (entry === END) return this.completion | LuaCompletion.Fallthrough;
		this.work.length = 1;
		this.work[0] = entry;
		while (this.work.length !== 0) {
			const node = this.work.pop()!;
			if (node === RETURN || this.seen[node] === this.generation) continue;
			this.seen[node] = this.generation;
			if (node === END) {
				this.completion |= LuaCompletion.Fallthrough;
				continue;
			}
			this.work.push(this.left[node]);
			if (this.right[node] !== this.left[node]) this.work.push(this.right[node]);
		}
		return this.completion;
	}

	private buildBody(body: LuaStatementSequence): number {
		this.body = body;
		const entry = this.buildBlock(body, END, undefined);
		if (this.labels.size !== 0) this.labels.clear();
		return entry;
	}

	private buildBlock(body: LuaStatementSequence, next: number, breakTarget: number | undefined): number {
		let entry = next;
		for (const cursor = body.cursor(body.length); cursor.retreat();) {
			const statement = cursor.statement!;
			switch (statement.kind) {
				case LuaSyntaxKind.ReturnStatement:
					entry = this.points === undefined ? RETURN : this.recordStatement(statement, RETURN);
					break;
				case LuaSyntaxKind.BreakStatement:
					if (breakTarget === undefined) {
						this.completion |= LuaCompletion.Unresolved;
						entry = RETURN;
					} else {
						entry = breakTarget;
					}
					break;
				case LuaSyntaxKind.DoStatement:
					entry = this.buildBlock(statement.block.body, entry, breakTarget);
					break;
				case LuaSyntaxKind.IfStatement: {
					const continuation = entry;
					for (let clauseIndex = statement.clauses.length - 1; clauseIndex >= 0; clauseIndex -= 1) {
						const clause = statement.clauses[clauseIndex];
						const branch = this.buildBlock(clause.block.body, continuation, breakTarget);
						if (clause.condition === null) {
							entry = branch;
						} else {
							const condition = this.createNode();
							if (this.points !== undefined) this.recordExpression(clause.condition, condition);
							this.bindCondition(condition, clause.condition, branch, entry);
							entry = condition;
						}
					}
					break;
				}
				case LuaSyntaxKind.WhileStatement: {
					const condition = this.createNode();
					if (this.points !== undefined) this.recordExpression(statement.condition, condition);
					const bodyEntry = this.buildBlock(statement.block.body, condition, entry);
					this.bindCondition(condition, statement.condition, bodyEntry, entry);
					entry = condition;
					break;
				}
				case LuaSyntaxKind.RepeatStatement: {
					const condition = this.createNode();
					if (this.points !== undefined) this.recordExpression(statement.condition, condition);
					const bodyEntry = this.buildBlock(statement.block.body, condition, entry);
					this.bindCondition(condition, statement.condition, entry, bodyEntry);
					entry = bodyEntry;
					break;
				}
				case LuaSyntaxKind.ForNumericStatement:
				case LuaSyntaxKind.ForGenericStatement: {
					const condition = this.createNode();
					if (this.points !== undefined) this.recordExpression(statement, condition);
					this.left[condition] = this.buildBlock(statement.block.body, condition, entry);
					this.right[condition] = entry;
					entry = condition;
					break;
				}
				case LuaSyntaxKind.GotoStatement: {
					const target = getLuaJumpBindings(this.body).targets.get(statement);
					if (target === undefined) {
						this.completion |= LuaCompletion.Unresolved;
						entry = RETURN;
					} else {
						entry = this.label(target);
					}
					break;
				}
				case LuaSyntaxKind.LabelStatement: {
					if (getLuaJumpBindings(this.body).problems.length !== 0) this.completion |= LuaCompletion.Unresolved;
					const label = this.label(statement);
					this.left[label] = entry;
					this.right[label] = entry;
					entry = label;
					break;
				}
				case LuaSyntaxKind.ErrorStatement:
					this.completion |= LuaCompletion.Unresolved;
					break;
				case LuaSyntaxKind.AssignmentStatement:
				case LuaSyntaxKind.LocalAssignmentStatement:
				case LuaSyntaxKind.LocalFunctionStatement:
				case LuaSyntaxKind.GlobalDeclarationStatement:
				case LuaSyntaxKind.GlobalFunctionStatement:
				case LuaSyntaxKind.FunctionDeclarationStatement:
				case LuaSyntaxKind.CallStatement:
				case LuaSyntaxKind.AwaitInterruptStatement:
				case LuaSyntaxKind.StructDeclarationStatement:
				case LuaSyntaxKind.BssDeclarationStatement:
				case LuaSyntaxKind.DataDeclarationStatement:
				case LuaSyntaxKind.RodataDeclarationStatement:
					if (this.points !== undefined) entry = this.recordStatement(statement, entry);
					break;
			}
		}
		return entry;
	}

	private recordStatement(statement: LuaStatement, next: number): number {
		const node = this.createNode();
		this.left[node] = next;
		this.right[node] = next;
		this.recordExpression(statement, node);
		return node;
	}

	private recordExpression(root: LuaAstNode, point: number): void {
		const points = this.points!;
		walkLuaAst(root, node => {
			if (node.kind === LuaSyntaxKind.Block) return false;
			points.set(node, point);
			if (node.kind === LuaSyntaxKind.FunctionExpression) return false;
		});
	}

	private createNode(): number {
		const node = this.nodeCount++;
		this.left[node] = RETURN;
		this.right[node] = RETURN;
		return node;
	}

	private label(statement: LuaLabelStatement): number {
		const retained = this.labels.get(statement);
		if (retained !== undefined) return retained;
		const node = this.createNode();
		this.labels.set(statement, node);
		return node;
	}

	private bindCondition(node: number, expression: LuaExpression, truthy: number, falsy: number): void {
		const condition = conditionValue(expression);
		this.left[node] = condition & Condition.True ? truthy : falsy;
		this.right[node] = condition & Condition.False ? falsy : truthy;
	}
}

/** A source-body CFG, constructed only for queries which need execution order. */
export class LuaSourceControlFlow {
	private readonly reachable: Uint8Array;
	private readonly without = new Map<number, Uint8Array>();

	public constructor(
		private readonly points: ReadonlyMap<LuaAstNode, number>,
		private readonly entry: number,
		private readonly left: readonly number[],
		private readonly right: readonly number[],
		private readonly resolved: boolean,
	) {
		this.reachable = this.reachableWithout(-1);
	}

	public dominates(initializer: LuaStatement, read: LuaExpression): boolean {
		if (!this.resolved) return false;
		const definition = this.points.get(initializer);
		const use = this.points.get(read);
		if (definition === undefined || use === undefined || definition === use || this.reachable[use] === 0) return false;
		let reachable = this.without.get(definition);
		if (reachable === undefined) {
			reachable = this.reachableWithout(definition);
			this.without.set(definition, reachable);
		}
		return reachable[use] === 0;
	}

	private reachableWithout(excluded: number): Uint8Array {
		const reached = new Uint8Array(this.left.length);
		const pending = [this.entry];
		while (pending.length !== 0) {
			const node = pending.pop()!;
			if (node === excluded || reached[node] !== 0) continue;
			reached[node] = 1;
			if (node === RETURN || node === END) continue;
			pending.push(this.left[node]);
			if (this.right[node] !== this.left[node]) pending.push(this.right[node]);
		}
		return reached;
	}
}

function conditionValue(expression: LuaExpression): Condition {
	switch (expression.kind) {
		case LuaSyntaxKind.NilLiteralExpression:
			return Condition.False;
		case LuaSyntaxKind.BooleanLiteralExpression:
			return expression.value ? Condition.True : Condition.False;
		case LuaSyntaxKind.NumericLiteralExpression:
		case LuaSyntaxKind.StringLiteralExpression:
		case LuaSyntaxKind.TableConstructorExpression:
		case LuaSyntaxKind.FunctionExpression:
			return Condition.True;
		case LuaSyntaxKind.UnaryExpression:
			if (expression.operator === LuaUnaryOperator.Not) {
				const operand = conditionValue(expression.operand);
				return ((operand & Condition.False) << 1) | ((operand & Condition.True) >> 1);
			}
			break;
		case LuaSyntaxKind.BinaryExpression:
			if (expression.operator === LuaBinaryOperator.And) {
				const left = conditionValue(expression.left);
				return (left & Condition.False) | (left & Condition.True ? conditionValue(expression.right) : 0);
			}
			if (expression.operator === LuaBinaryOperator.Or) {
				const left = conditionValue(expression.left);
				return (left & Condition.True) | (left & Condition.False ? conditionValue(expression.right) : 0);
			}
			break;
	}
	return Condition.Both;
}
