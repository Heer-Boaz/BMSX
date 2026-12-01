// Offline, reviewed source migration. This is not part of the product checker.
// Every applied type/effect comes from the accompanying review; unresolved
// functions stay unresolved and are reported without a Value/effect fallback.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const take = flag => { const at = args.indexOf(flag); return at < 0 ? undefined : args[at + 1]; };
const root = path.resolve(take('--root') ?? '.');
const syntaxRoot = path.resolve(take('--syntax-root') ?? root);
const reviewPath = path.resolve(root, take('--review') ?? 'plans/blua32-redesign-reports/L1-source-contracts.json');
const output = take('--inventory');
const apply = args.includes('--apply');
const verifyGenerators = args.includes('--verify-generators');
const selected = take('--files')?.split(',');
const { parseLuaChunk } = await import(pathToFileURL(path.join(syntaxRoot, 'toolchain/ts/lua/analysis/parse.ts')).href);
const { LuaSyntaxKind: K, LuaTableFieldKind: F } = await import(pathToFileURL(path.join(syntaxRoot, 'toolchain/ts/lua/syntax/ast/index.ts')).href);
const { walkLuaAst } = await import(pathToFileURL(path.join(syntaxRoot, 'toolchain/ts/lua/syntax/ast/traversal.ts')).href);
const review = JSON.parse(fs.readFileSync(reviewPath, 'utf8'));
const sha256 = text => createHash('sha256').update(text).digest('hex');
const nameOf = expression => {
  if (expression.kind === K.IdentifierExpression) return expression.name;
  if (expression.kind === K.MemberExpression) return `${nameOf(expression.base)}.${expression.member.name}`;
  return '<expression>';
};
const functionsIn = chunk => {
  const names = new Map();
  walkLuaAst(chunk, node => {
    if (node.kind === K.LocalAssignmentStatement) node.values.forEach((value, i) => {
      if (value.kind === K.FunctionExpression) names.set(value, node.names[i]?.name);
    });
    if (node.kind === K.AssignmentStatement) node.right.forEach((value, i) => {
      if (value.kind === K.FunctionExpression && node.left[i]) names.set(value, nameOf(node.left[i]));
    });
    if (node.kind === K.LocalFunctionStatement) names.set(node.functionExpression, node.name.name);
    if (node.kind === K.FunctionDeclarationStatement) names.set(node.functionExpression,
      node.name.path.map(part => part.name).join('.') + (node.name.method ? `:${node.name.method.name}` : ''));
    if (node.kind === K.TableConstructorExpression) for (const field of node.fields) {
      if (field.value.kind === K.FunctionExpression && field.kind === F.IdentifierKey) names.set(field.value, `field:${field.name}`);
    }
  });
  const functions = [];
  const occurrences = new Map();
  walkLuaAst(chunk, node => {
    if (node.kind !== K.FunctionExpression) return;
    const name = names.get(node) ?? '<anonymous>';
    const occurrence = (occurrences.get(name) ?? 0) + 1;
    occurrences.set(name, occurrence);
    functions.push({ node, name: `${name}#${occurrence}`, line: chunk.locations.range(node.span).start.line,
      offset: chunk.locations.offset(node.span.unit, node.span.start) });
  });
  return functions;
};
const reviewedByPath = new Map(review.modules.map(module => [module.path, module]));
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(file => file.endsWith('.lua'));
const inventory = [];
const publications = [];
const generators = { files: 0, functions: 0, chunks: 0, calls: 0, locals: 0 };
let changed = 0;
for (const file of files) {
  if (selected && !selected.includes(file)) continue;
  const absolute = path.join(root, file), source = fs.readFileSync(absolute, 'utf8');
  const moduleReview = reviewedByPath.get(file);
  if (verifyGenerators && !moduleReview?.generatedReason) continue;
  let chunk;
  try { chunk = parseLuaChunk(source, file).chunk; }
  catch (error) {
    inventory.push({ path: file, status: 'parse-error', error: String(error) });
    if (moduleReview && apply) throw error;
    continue;
  }
  if (verifyGenerators) {
    generators.files++;
    const actual = new Map();
    walkLuaAst(chunk, node => {
      if (node.kind !== K.CallExpression) return;
      const callee = nameOf(node.callee);
      const rule = { function_expression: [3, 'functions'], 'syntax_factory.chunk': [2, 'chunks'],
        call_expression: [4, 'calls'], local_statement: [4, 'locals'] }[callee];
      if (!rule) return;
      if (node.arguments.length !== rule[0]) throw new Error(`Missing explicit factory contract ${file}:${callee}`);
      generators[rule[1]]++;
      actual.set(callee, (actual.get(callee) ?? 0) + 1);
    });
    for (const callee of ['function_expression', 'syntax_factory.chunk']) {
      const expected = (moduleReview.generatedCalls ?? []).filter(call => call.callee === callee).length;
      if ((actual.get(callee) ?? 0) !== expected) throw new Error(`Unreviewed generated boundary ${file}:${callee}`);
    }
    continue;
  }
  const functions = functionsIn(chunk);
  const contracts = new Map((moduleReview?.functions ?? []).map(contract => [contract.offset === undefined ? contract.name : `offset:${contract.offset}`, contract]));
  const edits = [];
  for (const fn of functions) {
    const key = contracts.has(`offset:${fn.offset}`) ? `offset:${fn.offset}` : fn.name;
    const contract = contracts.get(key);
    if (!contract) {
      inventory.push({ path: file, function: fn.name, line: fn.line, status: 'unresolved',
        parameters: fn.node.parameters.map(parameter => parameter.name) });
      continue;
    }
    contracts.delete(key);
    if (!contract.reason || !Array.isArray(contract.parameters) || !Array.isArray(contract.results)
      || !Array.isArray(contract.effects)) throw new Error(`Incomplete reviewed contract ${file}:${fn.name}`);
    if (contract.parameters.length !== fn.node.parameters.length)
      throw new Error(`Parameter arity mismatch ${file}:${fn.name}`);
    if ((contract.parameters.concat(contract.results).some(type => /\bvalue\b/.test(type)) || contract.openResults || contract.variadic) && !contract.dynamicReason)
      throw new Error(`Explicit Value needs a semantic reason ${file}:${fn.name}`);
    const start = chunk.locations.offset(fn.node.span.unit, fn.node.span.start);
    const body = chunk.locations.offset(fn.node.body.span.unit, fn.node.body.startInclusive);
    const originalHeader = source.slice(start, body);
    const open = originalHeader.indexOf('(');
    if (open < 0) throw new Error(`Cannot locate function header ${file}:${fn.name}`);
    let depth = 1, close = open + 1;
    for (; close < originalHeader.length && depth; close++) {
      if (originalHeader[close] === '(') depth++;
      else if (originalHeader[close] === ')') depth--;
    }
    if (depth) throw new Error(`Unclosed function header ${file}:${fn.name}`);
    let headerEnd = start + close;
    if (fn.node.resultTypes !== undefined) {
      // Existing R1/R2 result types are primitive/nominal/array or a tuple.
      // Preserve every body comment and whitespace after the actual header.
      const afterParameters = source.slice(headerEnd, body);
      const colon = afterParameters.indexOf(':');
      if (colon < 0) throw new Error(`Missing annotated result ${file}:${fn.name}`);
      let at = headerEnd + colon + 1;
      while (/\s/.test(source[at])) at++;
      if (source[at] === '(') {
        let nesting = 1; at++;
        for (; at < body && nesting; at++) {
          if (source[at] === '(') nesting++;
          else if (source[at] === ')') nesting--;
        }
        if (nesting) throw new Error(`Unclosed result tuple ${file}:${fn.name}`);
        headerEnd = at;
      } else {
        const last = fn.node.resultTypes.at(-1);
        headerEnd = chunk.locations.offset(last.span.unit, last.span.end) + 1;
      }
    }
    if (fn.node.effects !== undefined) headerEnd = chunk.locations.offset(fn.node.effects.span.unit, fn.node.effects.span.end) + 1;
    const existingAbi = fn.node.abi === undefined ? '' : ' ' + source.slice(
      chunk.locations.offset(fn.node.abi.span.unit, fn.node.abi.span.start),
      chunk.locations.offset(fn.node.abi.span.unit, fn.node.abi.span.end) + 1);
    if (fn.node.abi !== undefined) headerEnd = chunk.locations.offset(fn.node.abi.span.unit, fn.node.abi.span.end) + 1;
    const prefix = originalHeader.slice(0, open + 1);
    if (contract.parameterNames && contract.parameterNames.length !== fn.node.parameters.length)
      throw new Error(`Parameter-name arity mismatch ${file}:${fn.name}`);
    const params = fn.node.parameters.map((parameter, index) => `${contract.parameterNames?.[index] ?? parameter.name}: ${contract.parameters[index]}`);
    if (fn.node.hasVararg) {
      if (!contract.variadic) throw new Error(`Variadic function lacks reviewed Value boundary ${file}:${fn.name}`);
      params.push('...: value');
    } else if (contract.variadic) throw new Error(`Review adds variadic arity ${file}:${fn.name}`);
    const results = contract.results.length === 1 && !contract.openResults ? contract.results[0]
      : `(${contract.results.concat(contract.openResults ? ['value...'] : []).join(', ')})`;
    const signature = `${prefix}${params.join(', ')}): ${results} effects(${contract.effects.join(', ')})${existingAbi}`;
    edits.push({ start, end: headerEnd, text: signature });
    inventory.push({ path: file, function: fn.name, line: fn.line, status: 'reviewed', ...contract });
  }
  if (contracts.size) throw new Error(`Unmatched reviews in ${file}: ${[...contracts.keys()].join(', ')}`);
  if (!moduleReview || !apply) continue;
  if (moduleReview.beforeSha256 && moduleReview.beforeSha256 !== sha256(source))
    throw new Error(`Source changed since review: ${file}`);
  for (const replacement of moduleReview.replacements ?? []) {
    const matches = [];
    for (let at = source.indexOf(replacement.before); at !== -1; at = source.indexOf(replacement.before, at + replacement.before.length)) matches.push(at);
    if (matches.length !== (replacement.count ?? 1))
      throw new Error(`Replacement match count differs from review: ${file}: ${replacement.before}`);
    for (const at of matches) edits.push({ start: at, end: at + replacement.before.length, text: replacement.after });
  }
  for (const generated of moduleReview.generatedCalls ?? []) {
    let occurrence = 0, target;
    walkLuaAst(chunk, node => {
      if (node.kind === K.CallExpression && nameOf(node.callee) === generated.callee) {
        occurrence++;
        if (occurrence === generated.occurrence) target = node;
      }
    });
    if (!target || target.arguments.length !== generated.oldArity)
      throw new Error(`Generated signature target changed ${file}:${generated.callee}#${generated.occurrence}`);
    if (!generated.reason) throw new Error(`Generated signature needs a reviewed reason in ${file}`);
    const at = chunk.locations.offset(target.span.unit, target.span.end);
    if (source[at] !== ')') throw new Error(`Generated call does not end in ')' in ${file}`);
    edits.push({ start: at, end: at, text: `, ${generated.signature}` });
  }
  for (const rule of moduleReview.factoryArities ?? []) {
    let count = 0;
    walkLuaAst(chunk, node => {
      if (node.kind !== K.CallExpression || nameOf(node.callee) !== rule.callee) return;
      if (!rule.oldArities.includes(node.arguments.length))
        throw new Error(`Factory arity changed ${file}:${rule.callee}`);
      const missing = rule.arity - node.arguments.length;
      if (missing < 0 || !rule.reason) throw new Error(`Invalid factory rule ${file}:${rule.callee}`);
      const at = chunk.locations.offset(node.span.unit, node.span.end);
      if (source[at] !== ')') throw new Error(`Factory call does not end in ')' in ${file}`);
      edits.push({ start: at, end: at, text: ', nil'.repeat(missing) });
      count++;
    });
    if (count !== rule.count) throw new Error(`Factory call count changed ${file}:${rule.callee}: ${count} vs ${rule.count}`);
  }
  edits.sort((left, right) => right.start - left.start);
  for (let i = 1; i < edits.length; i++) if (edits[i].end > edits[i - 1].start)
    throw new Error(`Overlapping edits in ${file}`);
  let next = source;
  for (const edit of edits) next = next.slice(0, edit.start) + edit.text + next.slice(edit.end);
  if (next !== source) { publications.push({ absolute, next }); changed++; }
}
// Validate all preimages and edits before changing any source file.
for (const publication of publications) fs.writeFileSync(publication.absolute, publication.next);
const summary = { reviewed: inventory.filter(row => row.status === 'reviewed').length,
  unresolved: inventory.filter(row => row.status === 'unresolved').length,
  parseErrors: inventory.filter(row => row.status === 'parse-error').length, changed };
if (verifyGenerators) summary.generators = generators;
if (output) fs.writeFileSync(path.resolve(root, output), JSON.stringify({ review: path.relative(root, reviewPath), summary, functions: inventory }, null, 2) + '\n');
process.stdout.write(JSON.stringify(summary) + '\n');
