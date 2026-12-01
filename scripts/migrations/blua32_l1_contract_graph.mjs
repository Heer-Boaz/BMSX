// Offline migration evidence. This file is deliberately outside the compiler.
// Authored bodies and existing callers may suggest an explicit declaration;
// unresolved inputs/callees remain unresolved, never an implicit Value contract.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const option = name => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };
const root = path.resolve(option('--root') ?? '.');
const syntaxRoot = path.resolve(option('--syntax-root') ?? root);
const selectedPrefixes = option('--select')?.split(',');
const overlays = (option('--overlay')?.split(',') ?? []).map(specification => {
  const separator = specification.indexOf('=');
  if (separator < 1) throw new Error('Overlay syntax is source/prefix=/worktree/root.');
  return { prefix: specification.slice(0, separator).replace(/\/$/, '') + '/', root: path.resolve(specification.slice(separator + 1)) };
});
const outputPath = path.resolve(root, option('--output') ?? 'plans/blua32-redesign-reports/L1/contract-graph.json');
const load = relative => import(pathToFileURL(path.join(syntaxRoot, relative)).href);
const { parseLuaChunk } = await load('toolchain/ts/lua/analysis/parse.ts');
const { buildLuaSemanticWorkspaceSnapshot } = await load('toolchain/ts/lua/semantic/model.ts');
const { walkLuaAst } = await load('toolchain/ts/lua/syntax/ast/traversal.ts');
const { LuaSyntaxKind: K, LuaBinaryOperator: B, LuaUnaryOperator: U,
  LuaMemberOperator: M, LuaTableFieldKind: F } = await load('toolchain/ts/lua/syntax/ast/index.ts');

const fileSet = new Set(execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0').filter(file => file.endsWith('.lua')));
for (const overlay of overlays) {
  for (const file of [...fileSet]) if (file.startsWith(overlay.prefix)) fileSet.delete(file);
  for (const absolute of execFileSync('rg', ['--files', path.join(overlay.root, overlay.prefix), '-g', '*.lua'], { encoding: 'utf8' }).trim().split('\n'))
    if (absolute) fileSet.add(path.relative(overlay.root, absolute));
}
const files = [...fileSet].sort();
const sourceErrors = [], inputs = [];
for (const file of files) {
  const sourceRoot = overlays.find(overlay => file.startsWith(overlay.prefix))?.root ?? root;
  const source = fs.readFileSync(path.join(sourceRoot, file), 'utf8');
  try { inputs.push({ path: file, source, chunk: parseLuaChunk(source, file).chunk }); }
  catch (error) { sourceErrors.push({ path: file, error: String(error) }); }
}
const commonModules = new Map(), cartModules = new Map();
for (const source of inputs) {
  if (source.path.startsWith('machine/bios/')) commonModules.set(source.path.slice(13, -4), source.path);
  else if (source.path.startsWith('cartlib/')) commonModules.set(source.path.slice(0, -4), source.path);
  else if (source.path.startsWith('testlib/')) commonModules.set(source.path.slice(0, -4), source.path);
  else if (source.path.startsWith('carts/')) {
    const [, cart, ...relative] = source.path.split('/');
    if (!cartModules.has(cart)) cartModules.set(cart, new Map());
    cartModules.get(cart).set(relative.join('/').slice(0, -4), source.path);
  }
}
const bindings = new Map();
for (const source of inputs) {
  const modules = new Map(commonModules);
  if (source.path.startsWith('carts/')) for (const pair of cartModules.get(source.path.split('/')[1])) modules.set(...pair);
  bindings.set(source.path, modules);
}
const snapshot = buildLuaSemanticWorkspaceSnapshot(inputs, bindings);
const resolver = snapshot.symbolResolver;
const allEffects = ['read_heap', 'write_heap', 'alloc', 'gc', 'suspend', 'trap', 'callback', 'mmio', 'unsafe'];
const bitOperators = new Set([B.BitwiseOr, B.BitwiseXor, B.BitwiseAnd, B.ShiftLeft, B.ShiftRight]);
const comparisonOperators = new Set([B.Equal, B.NotEqual, B.LessThan, B.LessEqual, B.GreaterThan, B.GreaterEqual]);
const references = new Set(['table', 'string', 'thread']);
const scalar = new Set(['i32', 'u32', 'f32', 'bool', 'word', 'addr', 'nil', 'value']);
const rawOrUnsigned = type => type === 'u32' || type === 'word' || type === 'addr' || type.startsWith('ptr:');
const cells = [], declarationCells = new Map(), expressionCells = new WeakMap();
const ownedCells = new Map();
const functions = [], functionByExpression = new WeakMap(), functionById = new Map();
const calls = [], callByExpression = new WeakMap(), transfers = [], computations = [];
const declarationById = new Map(), fileByNode = new WeakMap(), ownerByNode = new WeakMap();
const structuralFields = new Map(), namespaceRoots = new Map();
let generation = 0;
const cell = label => { const result = { id: cells.length, label, types: new Map(), needs: new Map(), reads: 0 }; cells.push(result); return result; };
const dcell = id => { if (!declarationCells.has(id)) declarationCells.set(id, cell(`declaration:${String(id)}`)); return declarationCells.get(id); };
const add = (target, type, reason, required = false) => {
  const values = required ? target.needs : target.types;
  if (!values.has(type)) { values.set(type, [reason]); generation++; }
  else if (reason && values.get(type).length < 3 && !values.get(type).includes(reason)) values.get(type).push(reason);
};
const flow = (source, target, reason, requirements = false) => transfers.push({ source, target, reason, requirements });
const at = (file, node) => `${file.file}:${file.chunk.locations.range(node.span).start.line}`;
const textOf = (file, node) => file.source.slice(file.chunk.locations.offset(node.span.unit, node.span.start),
  file.chunk.locations.offset(node.span.unit, node.span.end) + 1);
const typeText = (file, type) => textOf(file, type).trim();
const pathOf = expression => expression.kind === K.IdentifierExpression ? expression.name
  : expression.kind === K.MemberExpression ? `${pathOf(expression.base)}.${expression.member.name}` : undefined;
const fromSameProgram = (left, right) => !left.startsWith('carts/') || !right.startsWith('carts/')
  || left.split('/')[1] === right.split('/')[1];
const rawRead = type => type === 'word' ? 'word' : ['u8','u16','u32'].includes(type) ? 'u32'
  : ['i8','i16','i32'].includes(type) ? 'i32' : type === 'const_string_index' ? 'string'
  : type === 'f32' ? 'f32' : undefined;

for (const file of snapshot.files) {
  for (const declaration of file.decls) {
    declarationById.set(declaration.id, declaration);
    const target = dcell(declaration.id);
    if (declaration.typeRef) { target.annotation = typeText(file, declaration.typeRef); add(target, target.annotation, `${at(file, declaration)} annotation`); }
    if (declaration.pointerType) { target.annotation = `ptr:${typeText(file, declaration.pointerType)}`; add(target, target.annotation, `${at(file, declaration)} raw view`); }
  }
  walkLuaAst(file.chunk, node => {
    fileByNode.set(node, file);
    if (node.kind === K.RecordDeclarationStatement || node.kind === K.StructDeclarationStatement)
      structuralFields.set(`${file.file}:${node.name.name}`, new Map(node.fields.map(field => [field.name.name ?? field.name, field.typeRef])));
  });
  for (const entry of file.functionValueFlows) {
    const declaration = entry.declaration === undefined ? undefined : declarationById.get(entry.declaration);
    const start = file.chunk.locations.offset(entry.expression.span.unit, entry.expression.span.start);
    const id = `${file.file}:${start}`;
    const fn = { id, file, entry, name: declaration?.namePath.join('.') ?? '<anonymous>',
      node: entry.expression, parameters: [], results: [], returns: entry.returns.map(result => result.statement),
      localEffects: new Map(), effects: new Set(), dependencies: new Set(), unresolvedEffects: new Set(), calls: [], returnEdges: new Set() };
    functions.push(fn); functionByExpression.set(entry.expression, fn); functionById.set(id, fn);
    for (let index = 0; index < entry.parameters.length; index++) {
      const source = entry.parameters[index];
      const target = source.root.kind === 'declaration' ? dcell(source.root.declId) : cell(`${id}:receiver`);
      if (source.root.kind === 'owned') ownedCells.set(`${source.root.file}:${source.root.id}`, target);
      const parameter = entry.expression.parameters[index - (entry.implicitReceiver ? 1 : 0)];
      if (entry.implicitReceiver && index === 0) add(target, 'table', `${at(file, entry.expression)} explicit method receiver`, true);
      if (parameter?.typeRef) { target.annotation = typeText(file, parameter.typeRef); add(target, target.annotation, `${at(file, parameter)} annotation`); }
      target.parameter = { fn, index, name: parameter?.name ?? 'self' };
      fn.parameters.push(target);
    }
    let maximum = 0;
    for (const statement of fn.returns) maximum = Math.max(maximum, statement.expressions.length);
    maximum = Math.max(maximum, fn.node.resultTypes?.length ?? 0);
    for (let index = 0; index < maximum; index++) {
      const target = cell(`${id}:result:${index}`), annotation = fn.node.resultTypes?.[index];
      target.result = true;
      if (annotation) { target.annotation = typeText(file, annotation); add(target, target.annotation, `${at(file, annotation)} declared result`); }
      fn.results.push(target);
    }
    walkLuaAst(entry.expression.body, node => {
      ownerByNode.set(node, fn);
      if (node.kind === K.FunctionExpression) return false;
    });
  }
  if (file.chunk.constModule) {
    for (const exported of file.moduleValues) if (exported.source.steps.length === 0) {
      if (exported.source.root.kind === 'declaration') namespaceRoots.set(exported.source.root.declId, file.file);
      else if (exported.source.root.kind === 'owned') namespaceRoots.set(exported.source.root.syntax, file.file);
    }
  }
}

const readId = (file, node) => {
  const declared = file.declarationIdsBySyntax.get(node);
  if (declared !== undefined) return declared;
  const ref = file.referencesBySyntax.get(node);
  if (!ref) return;
  const target = resolver.resolveReference(ref), declaration = declarationById.get(target);
  if (declaration && fromSameProgram(file.file, declaration.file)) return target;
};
const preferred = target => {
  if (target.annotation !== undefined) return [target.annotation];
  if (target.needs.has('value')) return ['value'];
  const concreteNeeds = [...target.needs.keys()].filter(type => type !== 'integral');
  if (concreteNeeds.length === 1 && target.needs.has('table')) {
    const concrete = [...target.types.keys()].filter(type => type.startsWith('array<') || type.startsWith('buffer<')
      || type.startsWith('ptr:') || !scalar.has(type) && !references.has(type) && !type.startsWith('fn@') && !type.endsWith('?'));
    if (concrete.length) return concrete;
  }
  if (concreteNeeds.length === 1) return concreteNeeds;
  if (target.needs.has('integral') && concreteNeeds.length === 0) {
    if (target.types.has('word')) return ['word'];
    if (target.types.has('u32')) return ['u32'];
    return ['i32'];
  }
  return [...target.types.keys()];
};
const needs = (file, node, type, reason) => {
  if (!node) return;
  if (node.kind === K.IdentifierExpression) {
    const id = readId(file, node);
    if (id !== undefined) add(dcell(id), type, `${at(file, node)} ${reason}`, true);
    else {
      const bound = file.referencesBySyntax.get(node)?.binding;
      if (bound?.root.kind === 'owned') {
        const receiver = ownedCells.get(`${bound.root.file}:${bound.root.id}`);
        if (receiver) add(receiver, type, `${at(file, node)} ${reason}`, true);
      }
    }
  }
};
const addEffect = (fn, effect, reason) => {
  if (!fn) return;
  if (!fn.localEffects.has(effect)) fn.localEffects.set(effect, reason);
};
const dynamicEffect = (fn, reason) => { for (const effect of allEffects) addEffect(fn, effect, reason); };
const ownNamespace = (file, node) => {
  if (node.kind === K.IdentifierExpression) {
    const id = readId(file, node);
    if (namespaceRoots.has(id)) return true;
    for (const value of file.declarationValuesByDeclaration.get(id) ?? []) {
      if (value.source.steps.length !== 0 || value.source.root.kind !== 'module_import') continue;
      const imported = bindings.get(file.file).get(value.source.root.specifier);
      if (imported && resolver.getFileData(imported)?.chunk.constModule) return true;
    }
  }
  if (node.kind === K.CallExpression && pathOf(node.callee) === 'require' && node.arguments[0]?.kind === K.StringLiteralExpression) {
    const imported = bindings.get(file.file).get(node.arguments[0].value);
    return imported !== undefined && resolver.getFileData(imported)?.chunk.constModule === true;
  }
  if (node.kind === K.MemberExpression) return ownNamespace(file, node.base);
  return namespaceRoots.has(node);
};
const intrinsic = (name, args) => {
  if (['i32','u32','f32','word','addr'].includes(name)) return { parameters: [], results: [name], effects: name === 'f32' ? [] : ['trap'] };
  if (/^(?:i32|u32)\.bits$/.test(name ?? '')) return { parameters: [], results: [name.split('.')[0]], effects: [] };
  if (name === 'f32.from_bits') return { parameters: ['word'], results: ['f32'], effects: [] };
  if (!name?.startsWith('blua32.')) return;
  const operation = name.slice(7);
  if (['tag','payload','float_bits'].includes(operation)) return { parameters: ['value'], results: ['word'], effects: ['unsafe'] };
  if (['iadd','isub','imul','idiv','imod','fadd_bits','fsub_bits','fmul_bits','fdiv_bits'].includes(operation))
    return { parameters: ['word','word'], results: ['word'], effects: ['unsafe'] };
  if (['word_eq','word_lt','word_le','flt_bits','fle_bits','feq_bits'].includes(operation))
    return { parameters: ['word','word'], results: ['bool'], effects: ['unsafe'] };
  if (['fneg_bits','itof_bits'].includes(operation)) return { parameters: ['word'], results: ['word'], effects: ['unsafe'] };
  if (operation === 'float_from_bits') return { parameters: ['word'], results: ['f32'], effects: ['unsafe'] };
  if (operation === 'string_from_id') return { parameters: ['word'], results: ['string'], effects: ['unsafe','read_heap'] };
  if (operation === 'register_basis') return { parameters: [], results: ['addr'], effects: ['unsafe'] };
  if (operation === 'argument_count') return { parameters: [], results: ['i32'], effects: ['unsafe'] };
  if (operation === 'value_from_words') return { parameters: ['word','word'], results: ['value'], effects: ['unsafe'] };
  if (operation === 'argument_suffix') return { parameters: ['i32'], results: [], open: true, effects: ['unsafe'] };
  if (operation === 'svc_value') return { parameters: args.map(() => 'word'), results: ['value'], effects: ['unsafe','suspend','trap'] };
  if (operation === 'svc_values' || operation === 'svc_resumable') return { parameters: args.map(() => 'word'), results: [], open: true, effects: ['unsafe','suspend','trap'] };
  if (['reserve_window','jump_link','jump_register','rfe','svc','fault'].includes(operation))
    return { parameters: args.map(() => 'word'), results: [], effects: ['unsafe','suspend','trap'] };
  if (operation === 'trace' || operation === 'trace_sink') return { parameters: [], results: [], effects: allEffects };
};

function expression(file, node) {
  let target = expressionCells.get(node);
  if (target) return target;
  if (node.kind === K.IdentifierExpression) {
    const id = readId(file, node);
    if (id !== undefined) {
      target = dcell(id); expressionCells.set(node, target);
      if (file.referencesBySyntax.get(node)?.isWrite === false) target.reads++;
      return target;
    }
    const bound = file.referencesBySyntax.get(node)?.binding;
    if (bound?.root.kind === 'owned' && bound.steps.length === 0) {
      target = ownedCells.get(`${bound.root.file}:${bound.root.id}`);
      if (target) { target.reads++; expressionCells.set(node, target); return target; }
    }
  }
  target = cell(`${at(file, node)}:${K[node.kind] ?? node.kind}`); expressionCells.set(node, target);
  const reason = at(file, node), fn = ownerByNode.get(node);
  switch (node.kind) {
    case K.NumericLiteralExpression: add(target, node.value.kind === 'integer' ? 'i32' : 'f32', `${reason} numeric literal`); break;
    case K.StringLiteralExpression: add(target, 'string', `${reason} string literal`); break;
    case K.BooleanLiteralExpression: add(target, 'bool', `${reason} boolean literal`); break;
    case K.NilLiteralExpression: add(target, 'nil', `${reason} nil literal`); break;
    case K.VarargExpression: add(target, 'value', `${reason} authored variadic payload`); break;
    case K.FunctionExpression: {
      const declared = functionByExpression.get(node);
      if (declared) add(target, `fn@${declared.id}`, `${reason} authored function`);
      // Capturing function construction is an allocation; the compiler checks
      // the exact capture inventory after every source contract is present.
      if (fn) {
        let captures = false;
        walkLuaAst(node.body, child => {
          if (child.kind === K.FunctionExpression) return false;
          if (child.kind !== K.IdentifierExpression) return;
          const id = readId(file, child), declaration = declarationById.get(id);
          if (declaration && !declared.entry.declarationIds.includes(id) && !declaration.isGlobal) captures = true;
        });
        if (captures) addEffect(fn, 'alloc', `${reason} capturing closure`);
      }
      break;
    }
    case K.TableConstructorExpression:
      add(target, 'table', `${reason} authored Table constructor`);
      if (!ownNamespace(file, node)) addEffect(fn, 'alloc', `${reason} Table construction`);
      break;
    case K.SizeOfExpression:
    case K.OffsetOfExpression: add(target, 'i32', `${reason} static layout quantity`); break;
    case K.MemberExpression: {
      const base = expression(file, node.base);
      if (node.operator === M.Arrow) {
        addEffect(fn, 'unsafe', `${reason} raw field read`); addEffect(fn, 'read_heap', `${reason} raw field read`);
        computations.push(() => {
          for (const type of preferred(base)) if (type.startsWith('ptr:')) {
            const stored = structuralFields.get(`${file.file}:${type.slice(4)}`)?.get(node.member.name);
            const result = stored ? rawRead(stored.name) : undefined;
            if (result) add(target, result, `${reason} raw field ${stored.name}`);
          }
        });
      } else if (ownNamespace(file, node.base)) {
        const ref = file.referencesBySyntax.get(node.member);
        for (const id of ref ? resolver.resolveReferenceTargets(ref) : []) if (declarationById.has(id)) flow(dcell(id), target, `${reason} static namespace member`);
      } else {
        needs(file, node.base, 'table', 'object owner');
        computations.push(() => {
          const types = preferred(base);
          for (const type of types) {
            if (type === 'table' || type === 'value' || type === 'table?') {
              add(target, 'value', `${reason} dynamic Table member '${node.member.name}'`);
              dynamicEffect(fn, `${reason} Table member permits metamethod dispatch`);
            } else {
              const stored = structuralFields.get(`${file.file}:${type.replace(/\?$/, '')}`)?.get(node.member.name);
              if (stored) { add(target, typeText(file, stored), `${reason} declared managed field`); addEffect(fn, 'read_heap', reason); }
            }
          }
        });
      }
      break;
    }
    case K.IndexExpression: {
      const base = expression(file, node.base);
      expression(file, node.index);
      needs(file, node.base, 'table', 'indexed collection owner');
      computations.push(() => {
        for (const type of preferred(base)) {
          if (type.startsWith('array<')) { add(target, type.slice(6, type.lastIndexOf('>')), `${reason} typed array element`); addEffect(fn, 'read_heap', reason); addEffect(fn, 'trap', reason); }
          else if (type.startsWith('ptr:')) { const result = rawRead(type.slice(4).replace(/\[.*$/, '')); if (result) add(target, result, `${reason} raw indexed load`); addEffect(fn, 'unsafe', reason); addEffect(fn, 'read_heap', reason); }
          else if (type === 'table' || type === 'value' || type === 'table?') {
            add(target, 'value', `${reason} dynamic Table index`); dynamicEffect(fn, `${reason} Table index permits metamethod dispatch`);
          }
        }
      });
      break;
    }
    case K.UnaryExpression: {
      const operand = expression(file, node.operand);
      if (node.operator === U.Not) add(target, 'bool', `${reason} logical negation`);
      else if (node.operator === U.Length) { add(target, 'i32', `${reason} length`); addEffect(fn, 'read_heap', reason); }
      else if (node.operator === U.StringId) { needs(file, node.operand, 'string', 'constant string identifier'); add(target, 'word', `${reason} string identifier bits`); }
      else if (node.operator === U.Dereference) {
        computations.push(() => {
          for (const type of preferred(operand)) if (type.startsWith('ptr:')) {
            const result = rawRead(type.slice(4)); if (result) add(target, result, `${reason} ${type.slice(4)} raw load`);
          }
        });
        addEffect(fn, 'unsafe', `${reason} raw dereference`); addEffect(fn, 'read_heap', reason);
      } else {
        if (node.operator === U.BitwiseNot) needs(file, node.operand, 'integral', 'integer bit operation');
        computations.push(() => {
          for (const type of preferred(operand)) if (['i32','u32','f32','word','value'].includes(type)) {
            add(target, node.operator === U.BitwiseNot && type === 'f32' ? 'i32' : type, `${reason} numeric unary operation`);
            if (type === 'value') dynamicEffect(fn, `${reason} dynamic unary operation`);
          }
        });
      }
      break;
    }
    case K.BinaryExpression: {
      const left = expression(file, node.left), right = expression(file, node.right);
      if (node.operator === B.Equal || node.operator === B.NotEqual) {
        if (node.left.kind === K.NilLiteralExpression && right.parameter) add(right, 'nil', `${reason} authored nil discriminator`);
        if (node.right.kind === K.NilLiteralExpression && left.parameter) add(left, 'nil', `${reason} authored nil discriminator`);
      }
      if (comparisonOperators.has(node.operator)) add(target, 'bool', `${reason} comparison`);
      else if (node.operator === B.Concat) { add(target, 'string', `${reason} concatenation`); addEffect(fn, 'alloc', reason); }
      else if (node.operator === B.And || node.operator === B.Or) {
        if (node.operator === B.Or && left.parameter) add(left, 'nil', `${reason} authored optional-input default`);
        flow(left, target, `${reason} operand-preserving short circuit`); flow(right, target, `${reason} operand-preserving short circuit`);
        target.join = `${reason} authored operand-preserving short circuit`;
      } else {
        if (bitOperators.has(node.operator)) {
          needs(file, node.left, 'integral', 'integer bit operation'); needs(file, node.right, 'integral', 'integer bit operation');
        }
        if ([B.Divide,B.FloorDivide,B.Modulus].includes(node.operator)) addEffect(fn, 'trap', `${reason} numeric division/remainder`);
        computations.push(() => {
          const ls = preferred(left), rs = preferred(right);
          if (ls.includes('value') || rs.includes('value')) {
            add(target, 'value', `${reason} dynamic numeric operand`);
            dynamicEffect(fn, `${reason} dynamic numeric operation`);
          }
          for (const l of ls) for (const r of rs) {
            if (l === 'value' || r === 'value') { add(target, 'value', `${reason} dynamic numeric operands`); dynamicEffect(fn, `${reason} dynamic numeric operation`); }
            else if (l === r && ['i32','u32','f32','word','addr'].includes(l)) add(target, node.operator === B.Divide || node.operator === B.Exponent ? 'f32' : l, `${reason} typed arithmetic`);
            else if (['i32','f32'].includes(l) && ['i32','f32'].includes(r)) add(target, bitOperators.has(node.operator) ? 'i32' : 'f32', `${reason} mixed numeric arithmetic`);
            else if ((l === 'addr' && r === 'i32') || (l === 'i32' && r === 'addr')) add(target, 'addr', `${reason} address offset`);
          }
        });
      }
      computations.push(() => {
        if (node.operator !== B.And && node.operator !== B.Or && (preferred(left).includes('value') || preferred(right).includes('value')))
          dynamicEffect(fn, `${reason} operation on explicit dynamic payload`);
      });
      break;
    }
    case K.CallExpression: {
      const name = pathOf(node.callee), call = { file, node, name, fn, target, parameters: node.arguments.map(arg => expression(file, arg)), targets: [], results: [target] };
      calls.push(call); callByExpression.set(node, call); if (fn) fn.calls.push(call);
      if (node.method) needs(file, node.callee, 'table', 'method receiver');
      const api = intrinsic(name, node.arguments);
      if (name === 'require' && node.arguments[0]?.kind === K.StringLiteralExpression) {
        const imported = bindings.get(file.file).get(node.arguments[0].value), data = imported && resolver.getFileData(imported);
        if (data) {
          for (const value of data.moduleValues) if (value.statement.expressions[0]) flow(expression(data, value.statement.expressions[0]), target, `${reason} module result`);
        } else call.unresolved = `${reason} missing module ${node.arguments[0].value}`;
        addEffect(fn, 'read_heap', `${reason} module import`);
        call.kind = 'import';
      } else if (api) {
        call.api = api; call.kind = 'intrinsic';
        api.parameters.forEach((type, index) => needs(file, node.arguments[index], type, `intrinsic ${name} argument`));
        api.results.forEach((type, index) => {
          while (call.results.length <= index) call.results.push(cell(`${reason}:intrinsic-result:${index}`));
          add(call.results[index], type, `${reason} declared intrinsic ${name}`);
        });
        for (const effect of api.effects) addEffect(fn, effect, `${reason} intrinsic ${name}`);
        call.open = api.open === true;
      } else if ((name === 'array' || name === 'buffer') && node.typeArgument) {
        add(target, `${name}<${typeText(file, node.typeArgument)}>`, `${reason} typed ${name} construction`);
        call.kind = 'constructor'; addEffect(fn, 'alloc', reason);
      } else if (name && structuralFields.has(`${file.file}:${name}`)) {
        add(target, name, `${reason} declared aggregate constructor`);
        call.kind = 'constructor'; addEffect(fn, 'alloc', reason);
      } else {
        expression(file, node.callee);
      }
      break;
    }
  }
  return target;
}

// Build every expression before connecting statements and authored call targets.
for (const file of snapshot.files) walkLuaAst(file.chunk, node => {
  if (node.kind >= K.NumericLiteralExpression && node.kind <= K.OffsetOfExpression) expression(file, node);
});

const valuesAt = (file, expressions, count) => {
  const result = [];
  for (let index = 0; index < count; index++) {
    const written = expressions[index];
    if (written) result.push(expression(file, written));
    else {
      const last = expressions.at(-1);
      if (last?.kind === K.CallExpression && last.expandsResults) {
        const call = callByExpression.get(last), lane = index - expressions.length + 1;
        while (call.results.length <= lane) call.results.push(cell(`${at(file, last)}:result:${call.results.length}`));
        result.push(call.results[lane]);
      } else if (last?.kind === K.VarargExpression && last.expandsResults) result.push(expression(file, last));
      else { const nil = cell(`${file.file}:nilpadding:${index}`); add(nil, 'nil', 'authored assignment nil padding'); result.push(nil); }
    }
  }
  return result;
};

for (const file of snapshot.files) {
  for (const written of file.declarationValues) {
    const syntax = written.syntax;
    let source;
    if (syntax.kind === K.TableConstructorExpression) source = syntax.fields[written.index]?.value;
    else if (syntax.kind === K.AssignmentStatement) source = syntax.right[written.index];
    else if (syntax.kind === K.LocalAssignmentStatement) source = syntax.values[written.index];
    else if (syntax.kind === K.LocalFunctionStatement || syntax.kind === K.FunctionDeclarationStatement) source = syntax.functionExpression;
    if (source) flow(expression(file, source), dcell(written.declId), `${at(file, syntax)} authored declaration value`);
  }
  for (const callSite of file.callSites) {
    const call = callByExpression.get(callSite.expression); if (!call || call.kind) continue;
    for (const symbol of resolver.resolveCallableTargets(callSite)) {
      const declaration = declarationById.get(symbol);
      if (!declaration || !fromSameProgram(file.file, declaration.file)) continue;
      for (const entry of resolver.getDeclaredFunctions(symbol)) {
        const fn = functionByExpression.get(entry.expression);
        if (fn && !call.targets.includes(fn)) call.targets.push(fn);
      }
    }
    if (call.node.method) call.parameters.unshift(expression(file, call.node.callee));
    for (const fn of call.targets) {
      if (call.fn) call.fn.dependencies.add(fn);
      fn.parameters.forEach((target, index) => {
        const source = call.parameters[index];
        if (source) flow(source, target, `${at(file, call.node)} existing caller input`);
        else add(target, 'nil', `${at(file, call.node)} omitted fixed argument`);
      });
      // Runtime type discrimination is positive evidence of a polymorphic
      // input. It must not be narrowed merely because another branch indexes it.
      if (fn.file.file === 'machine/bios/base.lua' && fn.name === 'type')
        needs(file, call.node.arguments[0], 'value', 'authored runtime type discriminator');
    }
    computations.push(() => {
      if (call.targets.length) {
        for (const fn of call.targets) {
          for (let index = 0; index < fn.results.length; index++) {
            while (call.results.length <= index) call.results.push(cell(`${at(file, call.node)}:result:${index}`));
            for (const type of preferred(fn.results[index])) add(call.results[index], type, `${at(file, call.node)} authored result ${fn.id}`);
          }
          fn.parameters.forEach((formal, index) => {
            const actual = call.parameters[index];
            if (!actual?.parameter || actual.annotation) return;
            for (const [type] of formal.needs) if (type !== 'value')
              add(actual, type, `${at(file, call.node)} required by ${fn.name} parameter ${index}`, true);
          });
          if (fn.openResults) {
            call.open = true;
            for (let index = fn.fixedArity; index < call.results.length; index++)
              add(call.results[index], 'value', `${at(file, call.node)} authored open result protocol`);
          }
        }
      } else {
        const callee = expression(file, call.node.callee), candidates = preferred(callee);
        if (candidates.includes('value') || (call.node.method && candidates.some(type => type === 'table' || type === 'table?'))) {
          call.kind = 'dynamic'; call.open = true;
          for (const lane of call.results) add(lane, 'value', `${at(file, call.node)} call on actual dynamic payload`);
          dynamicEffect(call.fn, `${at(file, call.node)} actual dynamic callable dispatch`);
        }
        for (const candidate of candidates) if (candidate.startsWith('fn@')) {
          const target = functionById.get(candidate.slice(3));
          if (target && !call.targets.includes(target)) {
            call.targets.push(target); if (call.fn) call.fn.dependencies.add(target);
            target.parameters.forEach((formal, index) => {
              const actual = call.parameters[index];
              if (actual) flow(actual, formal, `${at(file, call.node)} captured callable input`);
            });
          }
        }
      }
    });
  }
  walkLuaAst(file.chunk, node => {
    const fn = ownerByNode.get(node), reason = at(file, node);
    if (node.kind === K.LocalAssignmentStatement) {
      const sources = valuesAt(file, node.values, node.names.length);
      node.names.forEach((name, index) => {
        const id = file.declarationIdsBySyntax.get(name); if (id === undefined) return;
        const target = dcell(id);
        flow(sources[index], target, `${reason} local initializer`, true);
        if (node.pointerTypeRefs[index]) {
          target.annotation = `ptr:${typeText(file, node.pointerTypeRefs[index])}`;
          if (node.values[index]) needs(file, node.values[index], 'addr', 'raw address view initialization');
        }
      });
    } else if (node.kind === K.LocalFunctionStatement) {
      const id = file.declarationIdsBySyntax.get(node.name);
      if (id !== undefined) flow(expression(file, node.functionExpression), dcell(id), `${reason} local callable declaration`);
    } else if (node.kind === K.FunctionDeclarationStatement) {
      const id = functionByExpression.get(node.functionExpression)?.entry.declaration;
      if (id !== undefined) flow(expression(file, node.functionExpression), dcell(id), `${reason} callable publication`);
    } else if (node.kind === K.AssignmentStatement) {
      const sources = valuesAt(file, node.right, node.left.length);
      node.left.forEach((left, index) => {
        if (left.kind === K.IdentifierExpression) {
          const id = readId(file, left); if (id !== undefined) flow(sources[index], dcell(id), `${reason} written assignment`, true);
          else addEffect(fn, 'write_heap', `${reason} global publication`);
        } else addEffect(fn, 'write_heap', `${reason} field/element publication`);
      });
    } else if (node.kind === K.ForNumericStatement) {
      const id = file.declarationIdsBySyntax.get(node.variable);
      if (id !== undefined) {
        flow(expression(file, node.start), dcell(id), `${reason} loop start`);
        flow(expression(file, node.limit), dcell(id), `${reason} loop limit`);
        if (node.step) flow(expression(file, node.step), dcell(id), `${reason} loop step`);
      }
    } else if (node.kind === K.ForGenericStatement) {
      for (const variable of node.variables) {
        const id = file.declarationIdsBySyntax.get(variable);
        if (id !== undefined) add(dcell(id), 'value', `${reason} generic iterator's heterogeneous results`);
      }
    } else if (node.kind === K.BssDeclarationStatement || node.kind === K.DataDeclarationStatement || node.kind === K.RodataDeclarationStatement) {
      const id = file.declarationIdsBySyntax.get(node.name);
      if (id !== undefined) { const target = dcell(id); target.annotation = `ptr:${typeText(file, node.typeRef)}`; add(target, target.annotation, `${reason} raw allocation address`); }
    }
  });
}

for (const fn of functions) {
  for (const parameter of fn.parameters) if (parameter.reads === 0 && !parameter.annotation && !parameter.needs.size)
    add(parameter, 'value', `${at(fn.file, fn.node)} intentionally ignored parameter '${parameter.parameter.name}' accepts any payload`, true);
}

const updateReturnShapes = () => {
  for (const fn of functions) {
    const arities = new Set(); let open = fn.node.openResults === true;
    for (const statement of fn.returns) {
      const written = statement.expressions, last = written.at(-1);
      let arity = written.length;
      if (last?.kind === K.VarargExpression && last.expandsResults) { arity--; open = true; }
      else if (last?.kind === K.CallExpression && last.expandsResults) {
        const call = callByExpression.get(last);
        if (call.open) { arity--; open = true; }
        else if (call.api) arity += call.api.results.length - 1;
        else if (call.targets.length) {
          const sizes = call.targets.map(target => target.fixedArity ?? target.results.length);
          arity += Math.min(...sizes) - 1;
          if (new Set(sizes).size > 1 || call.targets.some(target => target.openResults)) open = true;
        }
      }
      arities.add(arity);
    }
    if ((fn.entry.completion & 1) !== 0 || arities.size === 0) arities.add(0);
    open ||= arities.size > 1;
    const fixed = fn.node.resultTypes?.length ?? Math.min(...arities);
    const maximum = Math.max(...arities, fn.results.length);
    while (fn.results.length < maximum) {
      const target = cell(`${fn.id}:result:${fn.results.length}`); target.result = true; fn.results.push(target);
    }
    if (fn.fixedArity !== fixed || fn.openResults !== open) generation++;
    fn.fixedArity = fixed; fn.openResults = open; fn.observedArities = [...arities].sort((a,b) => a-b);
    for (const statement of fn.returns) {
      const start = fn.file.chunk.locations.offset(statement.span.unit, statement.span.start);
      if (fn.results.every((_result, index) => fn.returnEdges.has(`${start}:${index}`))) continue;
      const result = valuesAt(fn.file, statement.expressions, fn.results.length);
      result.forEach((source, index) => {
        const key = `${start}:${index}`;
        if (!fn.returnEdges.has(key)) {
          fn.returnEdges.add(key); flow(source, fn.results[index], `${at(fn.file, statement)} return lane ${index}`);
        }
      });
    }
  }
};

// Monotone facts with bounded provenance. No unresolved fact is filled in.
let passes = 0;
for (; passes < 80; passes++) {
  const before = generation;
  updateReturnShapes();
  for (const edge of transfers) {
    for (const type of preferred(edge.source)) add(edge.target, type, edge.reason);
    if (edge.requirements) for (const [type, reasons] of edge.target.needs)
      if (!edge.source.annotation && edge.source.parameter) add(edge.source, type, reasons[0], true);
  }
  for (const computation of computations) computation();
  if (before === generation) break;
}
if (passes === 80) throw new Error('Migration evidence graph did not converge; no declarations were written.');

for (const fn of functions) {
  for (const [effect] of fn.localEffects) fn.effects.add(effect);
  for (const call of fn.calls) if (!call.kind && call.targets.length === 0)
    fn.unresolvedEffects.add(`${at(fn.file, call.node)} unresolved callee '${call.name ?? '<expression>'}'`);
}
for (let pass = 0; pass < functions.length; pass++) {
  let changed = false;
  for (const fn of functions) for (const callee of fn.dependencies) {
    for (const effect of callee.effects) if (!fn.effects.has(effect)) { fn.effects.add(effect); changed = true; }
    for (const reason of callee.unresolvedEffects) if (!fn.unresolvedEffects.has(reason) && fn.unresolvedEffects.size < 8) { fn.unresolvedEffects.add(reason); changed = true; }
  }
  if (!changed) break;
}

const decision = target => {
  const types = preferred(target), observed = [...target.types.keys()], required = [...target.needs.keys()];
  const evidence = [...target.needs.values(), ...target.types.values()].flat().filter(Boolean).slice(0, 8);
  if (target.annotation !== undefined) return { type: target.annotation, evidence, source: 'declared' };
  if (required.filter(type => type !== 'integral').length > 1 && !required.includes('value'))
    return { unresolved: 'conflicting body requirements', required, observed, evidence };
  if (required.includes('value')) {
    if (observed.some(rawOrUnsigned)) return { unresolved: 'Dynamic API receives raw/unsigned input; semantic conversion needs review.', observed, evidence };
    return { type: 'value', evidence, source: 'explicit dynamic protocol' };
  }
  let options = [...new Set(types)];
  const nil = observed.includes('nil') || options.includes('nil'); options = options.filter(type => type !== 'nil');
  if (options.length === 0) {
    if (target.result && nil) return { type: 'nil', evidence, source: 'authored nil result' };
    return { unresolved: 'no concrete input or result evidence', observed, evidence };
  }
  if (options.length === 1) {
    let type = options[0];
    if (type.startsWith('ptr:')) type = 'addr';
    if (nil && type !== 'value') {
      if (rawOrUnsigned(type)) return { unresolved: 'Optional raw/unsigned scalar has no implicit Value representation.', observed, evidence };
      if (references.has(type) || type.startsWith('array<') || type.startsWith('buffer<') || type.startsWith('fn@') || !scalar.has(type) && !type.startsWith('ptr:')) type += type.endsWith('?') ? '' : '?';
      else return { type: 'value', evidence: [...evidence, 'Actual optional scalar/nil protocol has no scalar-nullable representation.'], source: 'explicit optional scalar protocol' };
    }
    return { type, evidence, source: required.length ? 'body requirement' : 'written dataflow' };
  }
  if (options.includes('value')) {
    if (options.some(rawOrUnsigned)) return { unresolved: 'Dynamic result joins a raw/unsigned payload; semantic conversion needs review.', observed, evidence };
    return { type: 'value', evidence, source: 'actual heterogeneous dynamic payload flow' };
  }
  if (options.every(type => type === 'i32' || type === 'f32')) return { type: 'value', evidence,
    source: 'authored mixed Integer/Float protocol preserves subtype' };
  if (target.join && options.every(type => ['bool','string','table','i32','f32','nil'].includes(type)))
    return { type: 'value', evidence: [...evidence, target.join], source: 'authored heterogeneous operand selection' };
  return { unresolved: 'incompatible concrete candidates need API review', candidates: options, observed, evidence };
};
const minimalEffects = effects => allEffects.filter(effect => effects.has(effect)
  && !(effects.has('alloc') && ['read_heap','write_heap','gc','suspend','trap'].includes(effect))
  && !(effects.has('write_heap') && effect === 'read_heap'));
const contracts = new Map();
for (const fn of functions) {
  const parameters = fn.parameters.map(decision), results = fn.results.slice(0, fn.fixedArity).map(decision);
  const arities = new Set(fn.observedArities);
  const openCalls = fn.returns.filter(statement => {
    const last = statement.expressions.at(-1);
    return last?.kind === K.VarargExpression && last.expandsResults || last?.kind === K.CallExpression && last.expandsResults && callByExpression.get(last)?.open;
  });
  const openResults = fn.openResults;
  const contract = { path: fn.file.file, id: fn.id, function: fn.name, line: fn.file.chunk.locations.range(fn.node.span).start.line,
    sourceSha256: createHash('sha256').update(fn.file.source).digest('hex'), implicitReceiver: fn.entry.implicitReceiver,
    parameters: parameters.map((result, index) => ({ name: fn.parameters[index].parameter.name, ...result })),
    results, variadic: fn.node.hasVararg, openResults,
    effects: minimalEffects(fn.effects), effectEvidence: [...fn.localEffects].map(([effect, reason]) => ({ effect, reason })),
    unresolvedEffects: [...fn.unresolvedEffects], callerCount: calls.filter(call => call.targets.includes(fn)).length,
    returnedArities: [...arities].sort((a,b) => a-b) };
  if (openResults) contract.openResultReason = openCalls.length ? 'Authored expanding dynamic/variadic return.' : 'Authored returns have observably different tuple arities.';
  contracts.set(fn.id, contract);
}

const expandCallable = (type, chain = new Set()) => {
  if (!type?.startsWith('fn@')) return type;
  const nullable = type.endsWith('?'), id = type.slice(3, nullable ? -1 : undefined);
  if (chain.has(id)) return;
  const contract = contracts.get(id);
  if (!contract || contract.unresolvedEffects.length) return;
  const visited = new Set(chain); visited.add(id);
  const parameters = contract.parameters.map(result => expandCallable(result.type, visited));
  const results = contract.results.map(result => expandCallable(result.type, visited));
  if (parameters.includes(undefined) || results.includes(undefined)) return;
  return `fn(${parameters.concat(contract.variadic ? ['...: value'] : []).join(', ')}): (${results.concat(contract.openResults ? ['value...'] : []).join(', ')}) effects(${contract.effects.join(', ')})${nullable ? '?' : ''}`;
};
for (const contract of contracts.values()) {
  for (const result of [...contract.parameters, ...contract.results]) if (result.type?.startsWith('fn@')) {
    result.functionIdentity = result.type;
    const type = expandCallable(result.type);
    if (type === undefined) { delete result.type; result.unresolved = 'Callable target still has unresolved or recursive signature.'; }
    else result.type = type;
  }
  contract.status = contract.parameters.concat(contract.results).every(result => result.type !== undefined)
    && contract.unresolvedEffects.length === 0 ? 'candidate' : 'unresolved';
}
const selected = [...contracts.values()].filter(contract => !selectedPrefixes || selectedPrefixes.some(prefix => contract.path.startsWith(prefix)));
const summary = { files: inputs.length, parseErrors: sourceErrors.length, functions: functions.length, selected: selected.length,
  candidates: selected.filter(contract => contract.status === 'candidate').length, unresolved: selected.filter(contract => contract.status === 'unresolved').length,
  calls: calls.length, unresolvedCalls: calls.filter(call => !call.kind && call.targets.length === 0).length, passes,
  parameters: selected.flatMap(contract => contract.parameters).reduce((counts, parameter) => {
    const type = parameter.type ?? '<unresolved>'; counts[type] = (counts[type] ?? 0) + 1; return counts;
  }, {}) };
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, JSON.stringify({ purpose: 'Offline body/caller evidence; candidates require review and product compiler validation. No unknown-to-Value fallback.',
  sourceRoot: root, overlays, summary, sourceErrors, functions: selected }, null, 2) + '\n');
process.stdout.write(JSON.stringify({ ...summary, parameters: undefined, output: path.relative(root, outputPath) }) + '\n');
