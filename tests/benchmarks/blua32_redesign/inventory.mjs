// Read-only consumer census. Run from repository: node --import tsx <this-file> [repo] [output.json]
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const root = path.resolve(process.argv[2] ?? '.');
const output = process.argv[3];
const require = createRequire(path.join(root, 'package.json'));
const ts = require('typescript');
const moduleAt = file => import(pathToFileURL(path.join(root, file)).href);
const { parseLuaChunk } = await moduleAt('toolchain/ts/lua/analysis/parse.ts');
const { LuaSyntaxKind: K, LuaTableFieldKind: F } = await moduleAt('toolchain/ts/lua/syntax/ast/index.ts');
const { walkLuaAst } = await moduleAt('toolchain/ts/lua/syntax/ast/traversal.ts');
const system = await moduleAt('toolchain/ts/rompack/system.ts');
const { DEFAULT_LUA_BUILTIN_FUNCTIONS } = await moduleAt('toolchain/ts/lua/builtin_descriptors.ts');
const { ROM_GENERATED_MODULE_PATHS } = await moduleAt('toolchain/ts/rompack/generated_modules.ts');
const { isRuntimeLuaSourcePath } = await moduleAt('toolchain/ts/lua/source_paths.ts');
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean).sort();
const fileSet = new Set(files);
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const hash = text => createHash('sha256').update(text).digest('hex');
const sourcePhase = file => file.startsWith('machine/bios/') ? 'L1,M1' : file.startsWith('cartlib/') ? 'L1,M2' : file.startsWith('carts/runtime_bench/') ? 'R1,R2,L1,M3c' : file.startsWith('carts/pietious/') ? 'L1,M2,M3a' : file.startsWith('carts/nemesis_s/') ? 'L1,M2,M3b' : file.startsWith('carts/') ? 'L1,M2,M3c' : 'L1,owning-contract-gate';
const luaSources = [], apiModules = [], luaGenerators = [];
const syntaxName = expr => {
 if (!expr) return '';
 if (expr.kind === K.IdentifierExpression) return expr.name;
 if (expr.kind === K.MemberExpression) return `${syntaxName(expr.base)}.${expr.member.name}`;
 if (expr.kind === K.StringLiteralExpression) return JSON.stringify(expr.value);
 if (expr.kind === K.CallExpression) return `${syntaxName(expr.callee)}(...)`;
 return '<expression>';
};
for (const file of files.filter(file => file.endsWith('.lua'))) {
 const source = read(file), record = { path: file, sha256: hash(source), phase: sourcePhase(file), runtimeSourcePath: isRuntimeLuaSourcePath(file), requires: [], functions: 0 };
 try {
  const { chunk } = parseLuaChunk(source, file);
  const loc = node => chunk.locations.range(node.span).start.line;
  const functionSpec = fn => ({ parameters: fn.parameters.map(p => p.name), vararg: fn.hasVararg });
  const api = { path: file, topLevelFunctions: [], topLevelAssignments: [], returnedSurfaces: [] };
  const initializers = new Map();
  for (const statement of chunk.body) {
   if (statement.kind === K.LocalAssignmentStatement) statement.names.forEach((name, i) => initializers.set(name.name, statement.values[i]));
   if (statement.kind === K.LocalFunctionStatement) initializers.set(statement.name.name, statement.functionExpression);
  }
  const surface = (expr, name, seen = new Set()) => {
   if (!expr) return { name, kind: 'absent' };
   if (expr.kind === K.FunctionExpression) return { name, kind: 'function', ...functionSpec(expr) };
   if (expr.kind === K.TableConstructorExpression) return { name, kind: 'table', members: expr.fields.map((field, index) => surface(field.value, field.kind === F.IdentifierKey ? field.name : field.kind === F.ExpressionKey ? syntaxName(field.key) : `[${index+1}]`, new Set(seen))) };
   if (expr.kind === K.IdentifierExpression && initializers.has(expr.name) && !seen.has(expr.name)) { seen.add(expr.name); const resolved=surface(initializers.get(expr.name),name,seen); return { ...resolved, local: expr.name }; }
   return { name, kind: 'value-or-alias', expression: syntaxName(expr) };
  };
  for (const statement of chunk.body) {
   if (statement.kind === K.FunctionDeclarationStatement) api.topLevelFunctions.push({ name: statement.name.path.map(p => p.name).join('.')+(statement.name.method?':'+statement.name.method.name:''), line: loc(statement), ...functionSpec(statement.functionExpression) });
   if (statement.kind === K.AssignmentStatement) statement.left.forEach((left,i)=>api.topLevelAssignments.push({ name: syntaxName(left), line: loc(statement), value: surface(statement.right[i],syntaxName(left)) }));
   if (statement.kind === K.ReturnStatement) api.returnedSurfaces.push(...statement.expressions.map((expr,i)=>surface(expr,`return[${i+1}]`)));
  }
  walkLuaAst(chunk, node => {
   if (node.kind === K.FunctionExpression) record.functions++;
   if (node.kind === K.CallExpression && syntaxName(node.callee)==='require') record.requires.push({ line:loc(node), module:node.arguments[0]?.kind===K.StringLiteralExpression ? node.arguments[0].value : '<dynamic>' });
  });
  record.entryModule=chunk.entryModule; record.constModule=chunk.constModule;
  if (file.startsWith('machine/bios/') || file.startsWith('cartlib/')) apiModules.push(api);
 } catch(error) { record.parseError = String(error); }
 if (/lua_compiler\.(?:compile|compile_syntax|syntax_factory|syntax)\b|require\(['"]compiler\//.test(source) || file.startsWith('machine/bios/compiler/')) luaGenerators.push(file);
 luaSources.push(record);
}
const scripts=files.filter(file => /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/.test(file) && !file.startsWith('third_party/'));
const imports=new Map(), embedded=[];
const luaMarker = /\bmodule\s*<\s*(?:const|entry)\s*>|\blocal\s+[A-Za-z_]\w*\s*(?:<\s*const\s*>|=)|\bfunction(?:\s+[A-Za-z_]\w*(?:[.:][A-Za-z_]\w*)*)?\([^)]*\)[\s\S]*?\bend\b|\brequire\s*\(\s*['"](?:cartlib\/|kernel\/|bmsx\/)|^\s*return\s+[^;]*$/;
const resolveImport=(from,value)=>{
 if(!value.startsWith('.'))return;
 const base=path.posix.normalize(path.posix.join(path.posix.dirname(from),value));
 return [base,base+'.ts',base+'.tsx',base+'.mjs',base+'.js',base+'/index.ts',base+'/index.js'].find(f=>fileSet.has(f));
};
for (const file of scripts) {
 const source=read(file), tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true), deps=new Set(), hits=[];
 function visit(node) {
  if ((ts.isImportDeclaration(node)||ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) { const resolved=resolveImport(file,node.moduleSpecifier.text); if(resolved)deps.add(resolved); }
  if(ts.isCallExpression(node) && (node.expression.kind===ts.SyntaxKind.ImportKeyword || ts.isIdentifier(node.expression)&&node.expression.text==='require') && node.arguments[0]&&ts.isStringLiteral(node.arguments[0])) { const resolved=resolveImport(file,node.arguments[0].text);if(resolved)deps.add(resolved); }
  if(ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node)) {
   if(luaMarker.test(node.text))hits.push(tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1);
  } else if(ts.isTemplateExpression(node)) {
   const text=node.head.text+node.templateSpans.map(s=>s.literal.text).join('${expression}');
   if(luaMarker.test(text))hits.push(tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1);
  }
  ts.forEachChild(node,visit);
 }
 visit(tree); imports.set(file,[...deps].sort());
 if(hits.length)embedded.push({path:file,sha256:hash(source),lines:[...new Set(hits)].sort((a,b)=>a-b),phase:file.startsWith('tests/')?'L1,owning-contract-gate':'L1,M1,M2,I1'});
}
const seed = file => file.startsWith('toolchain/ts/lua/') || file.startsWith('toolchain/ts/firmware/') || file.startsWith('machine/ts/spec/blua32/') || file.startsWith('machine/ts/machine/cpu/') || file==='machine/ts/spec/bmsx/bios.ts' || file.startsWith('toolchain/ts/rompack/blua32_');
const closure=new Set(scripts.filter(seed));let changed=true;
while(changed){changed=false;for(const[file,deps]of imports)if(!closure.has(file)&&deps.some(dep=>closure.has(dep))){closure.add(file);changed=true;}}
const native=files.filter(file=>/\.(?:h|hpp|cpp|c|cc|cxx)$/.test(file)&&['machine/cpp/','hosts/','tests/','scripts/'].some(prefix=>file.startsWith(prefix)));
// Role is an explicit audit decision based on manifests, entries and test use.
// Cart manifests contain no product/conformance classification field.
const cartRoleGroups = {
 'game-product': ['2024','2025','bricklane','nemesis_s','pietious','starcatch'],
 'benchmark-product': ['cpu_soak','lua_rebuild_bench','runtime_bench'],
 'starter-product': ['emptycart'],
 'hardware-demo-product': ['bare_metal_cart'],
 'data-only-conformance': ['cartridge_data_conformance','cartridge_manual_data'],
 'conformance-fixture': ['cartlib_test','cartridge_conformance','fade_probe','hot_resume_test','model_pass_test','monitor_fault_probe','renderhwtest','repeat_scope_probe','studio_test','system_print_test','vblanktest'],
 'manual-conformance-example': ['apu_download_manual','apu_manual','bios_base_manual','bios_format_manual','bios_loader_manual','bios_math_manual','bios_os_manual','bios_pack_manual','bios_pattern_manual','bios_string_manual','bios_table_manual','cartridge_manual','coroutines_manual','cpu_irq_manual','cpu_manual','cpu_values_manual','display_manual','dma_manual','geo_manual','geo_scene_manual','gpu_coverage_manual','gpu_dither_manual','gpu_dma_manual','gpu_manual','gte_clip_manual','gte_cue_manual','gte_manual','imgdec_manual','input_manual','irq_manual','iterators_manual','language_manual','loops_manual','memory_fault_manual','memory_manual','memory_recovery_manual','modules_manual','pcrtc_mix_manual','pcrtc_sampling_manual','pcrtc_window_manual','system_manual'],
};
const cartRoles = new Map(Object.entries(cartRoleGroups).flatMap(([role,ids])=>ids.map(id=>[id,role])));
const allTestSourceOwners = scripts.filter(file=>file.startsWith('tests/'));

const structuredAssets=files.filter(file=>/\.(?:json|ya?ml|rommanifest)$/.test(file)&&['carts/','cartlib/','machine/bios/','testlib/','tests/'].some(prefix=>file.startsWith(prefix))).map(file=>({path:file,sha256:hash(read(file)),phase:sourcePhase(file)}));
const carts=files.filter(file=>file.startsWith('carts/')&&file.endsWith('.rommanifest')).map(manifest=>{
 const cart=manifest.split('/')[1], sources=luaSources.filter(s=>s.path.startsWith(`carts/${cart}/`)),source=read(manifest);
 if(!cartRoles.has(cart))throw new Error(`Unclassified registered cart ${cart}: review its manifest, entry and tests, then assign a role explicitly.`);
 return {id:cart,role:cartRoles.get(cart),manifest,manifestSha256:hash(source),title:/^title:\s*(.*)$/m.exec(source)?.[1],dataOnly:sources.length===0,entryModules:sources.filter(s=>s.entryModule).map(s=>s.path),sources:sources.map(s=>s.path),tests:files.filter(f=>f.startsWith(`tests/carts/${cart}/`)),phase:sourcePhase(`carts/${cart}/`)};
});
const result={baseCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),method:{tracked:'git ls-files -z',lua:'All tracked .lua; parsed using the current Lua parser. Top-level API inventory is conservative: declarations + assignments + returned surfaces, including private aliases; no API may be omitted by claiming it is currently unreachable.',embedded:'TypeScript AST string/template nodes with Lua markers; locations are candidates, not a count of complete compilable chunks. All transitive Lua/ABI importing tests are separately included, covering trivial/fractured/indirect source construction.',closure:'Reverse transitive imports from Lua frontend/compiler, stock firmware, BLua spec/CPU and BLua image modules. Conservative include, not a runtime dependency claim.',native:'Conservative complete native set under machine/cpp, hosts, tests and scripts; includes unrelated render/audio code to avoid omitted ABI, memory, image, replay or debug readers.',cartRoles:'Explicit audit classifications; not a category claimed by the manifests. New unclassified carts fail discovery.',allTestSourceOwners:'All tracked JS/TS test-source owners are listed as a conservative superset, so trivial Lua fragments, helper-generated programs and negative parser fixtures cannot disappear merely by missing the literal marker.'},counts:{carts:carts.length,dataOnlyCarts:carts.filter(x=>x.dataOnly).length,lua:luaSources.length,byRoot:Object.fromEntries([...new Set(luaSources.map(x=>x.path.split('/')[0]))].map(root=>[root,luaSources.filter(x=>x.path.startsWith(root+'/')).length])),apiModules:apiModules.length,embeddedOwners:embedded.length,embeddedTestOwners:embedded.filter(x=>x.path.startsWith('tests/')).length,transitiveConsumers:closure.size,nativeConsumers:native.length,luaGeneratorOwners:luaGenerators.length,allTestSourceOwners:allTestSourceOwners.length,structuredAssets:structuredAssets.length},carts,structuredAssets,luaSources,apiModules,embeddedSourceOwners:embedded,luaGeneratorOwners:luaGenerators,generatedModulePaths:ROM_GENERATED_MODULE_PATHS,allTestSourceOwners,builtinAuthoringDescriptors:DEFAULT_LUA_BUILTIN_FUNCTIONS.map(({name,params,signature})=>({name,params,signature})),bios:{publishedFunctionSlots:system.BIOS_FUNCTION_EXPORTS,managedEntries:system.BIOS_MANAGED_ENTRIES,staticEntries:{prepared:system.BIOS_PREPARED_ENTRY,userIrq:system.BIOS_USER_IRQ_ENTRY,exceptionBridge:system.BIOS_EXCEPTION_BRIDGE},kernelRoots:system.SYSTEM_KERNEL_MODULES},transitiveConsumers:[...closure].sort(),nativeConsumers:native};
const json=JSON.stringify(result,null,2)+'\n'; if(output)fs.writeFileSync(output,json);else process.stdout.write(json);
process.stderr.write(JSON.stringify(result.counts)+'\n');
