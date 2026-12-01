// A focused owner check: imported baseline diagnostics are reported separately.
import ts from 'typescript';
import path from 'node:path';
const root = path.resolve('.');
const config = ts.readConfigFile(path.join(root, 'tsconfig.base.json'), ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const directory = path.join(root, 'tests/benchmarks/blua32_redesign');
const files = ts.sys.readDirectory(directory, ['.ts', '.mts']);
const program = ts.createProgram(files, {...parsed.options, noEmit:true});
const all = ts.getPreEmitDiagnostics(program);
const own = all.filter(diagnostic => diagnostic.file?.fileName.startsWith(directory + path.sep));
console.log(JSON.stringify({scope:'new benchmark owners only; not a full-project typecheck',
  newOwnerDiagnostics:own.length,importedDiagnostics:all.length-own.length,files:files.length}));
if (own.length) {
  console.log(ts.formatDiagnosticsWithColorAndContext(own, {
    getCanonicalFileName:file=>file, getCurrentDirectory:()=>root, getNewLine:()=> '\n',
  }));
  process.exitCode = 1;
}
