import assert from 'node:assert/strict';
import test from 'node:test';
import { RecordTypeKind as K, type ProgramRecordType } from '../../toolchain/ts/lua/compiler/record_types';
import { buildLuaSemanticWorkspaceSnapshot } from '../../toolchain/ts/lua/semantic/model';
import { RecordTypes } from '../../toolchain/ts/lua/static/record_types';
import { createPathModuleBindingsFixture } from '../helpers/lua_semantic_project';

function validate(source: string, imports: readonly ProgramRecordType[] = []): RecordTypes {
	const sources = [{ path: 'main', source }];
	const records = new RecordTypes(buildLuaSemanticWorkspaceSnapshot(sources, createPathModuleBindingsFixture(['main'])), imports);
	records.validate(); return records;
}

const rejected: readonly [string, string, RegExp][] = [
	['upper literal overflow', 'local n:u32 = 4294967296', /outside u32 range/],
	['negative literal context', 'local n:u32 = -1', /outside u32 range/],
	['conversion literal overflow', 'local n = u32(4294967296)', /outside u32 range/],
	['unsigned nullable', 'local n:u32? = nil', /Only managed references/],
	['implicit signed operand', 'local a:u32=1 local b:i32=2 local c=a+b', /same unsigned type/],
	['implicit float operand', 'local a:u32=1 local c=a+2.0', /same unsigned type/],
	['implicit signed comparison', 'local a:u32=1 local b:i32=2 return a<b', /same unsigned type/],
	['unsigned shift count', 'local a:u32=1 local b:u32=2 local c=a<<b', /i32 shift count/],
	['signed shift unsigned count', 'local a:i32=1 local b:u32=2 local c=a<<b', /i32 shift count/],
	['dynamic boxing', 'local a = box(u32(1))', /cannot be boxed/],
	['dynamic unbox', 'local a=unbox<u32>(box(1))', /no Value tag/],
	['table element', 'local a={u32(1)}', /table stores dynamic Values/],
	['table key', 'local a={[u32(1)]=1}', /table key cannot be u32/],
	['table store', 'local t={} t.x=u32(1)', /dynamic table field/],
	['table lookup', 'local t={} local x=t[u32(1)]', /dynamic table key/],
	['value field', 'record box value:value end local b=box{value=u32(1)}', /Expected value, received u32/],
	['value array', 'local a=array<value>{u32(1)}', /Expected value, received u32/],
	['value local', 'local n:value=u32(1)', /Expected value, received u32/],
	['dynamic argument', 'print(u32(1))', /unknown or dynamic call/],
	['untyped argument', 'local f=function(x) return x end local n=f(u32(1))', /explicitly typed u32 parameter/],
	['signed parameter', 'local f=function(x:i32):i32 return x end local n=f(u32(1))', /Expected i32, received u32/],
	['signed result', 'local f=function():i32 return u32(1) end', /Expected i32, received u32/],
	['signed assignment', 'local n:u32=1 local x:i32=2 n=x', /Expected u32, received i32/],
	['unsigned index', 'local a=array<u32>(2) local n=a[u32(1)]', /Expected i32, received u32/],
	['unsigned array length', 'local a=array<u32>(u32(2))', /Expected i32, received u32/],
	['unsigned numeric for', 'for i=u32(0),u32(3) do end', /Numeric for uses signed loop controls/],
	['condition truthiness', 'local n:u32=0 if n then end', /no dynamic truthiness/],
	['not truthiness', 'local n:u32=0 local b=not n', /no dynamic truthiness/],
	['operand selecting truthiness', 'local n:u32=0 local b=n or n', /not a dynamic Value/],
	['float word reinterpretation', 'local n=u32.bits(1.0)', /requires an i32 or u32 word/],
	['signed float bits', 'local signed:i32=1 local n=f32.from_bits(signed)', /Expected u32, received i32/],
	['unsigned float bits source', 'local n=f32.bits(u32(1))', /Expected f32, received u32/],
	['unsigned module Value result', 'return u32(1)', /module Value result/],
	['unsigned result through pcall', 'local f=function():u32 return 4294967295 end return pcall(f)', /function with a u32 parameter or result/],
	['unsigned parameter through table', 'local f=function(n:u32):i32 return i32.bits(n) end local t={f=f}', /function with a u32 parameter or result/],
	['unsigned callable boxing', 'local f=function():u32 return 1 end local v=box(f)', /function with a u32 parameter or result/],
	['unsigned callable result escape', 'local factory=function() return function():u32 return 1 end end', /function with a u32 parameter or result/],
	['mixed inferred result', 'local f=function(flag) if flag then return u32(1) end return 1 end local value=f(true)', /u32 result cannot join/],
	['typed Value callable', 'local f=function():u32 return 1 end local v:value=f', /function with a u32 parameter or result/],
	['Value field callable', 'record box f:value end local fn=function():u32 return 1 end local v=box{f=fn}', /function with a u32 parameter or result/],
	['global callable assignment', 'local f=function():u32 return 1 end global_f=f', /function with a u32 parameter or result/],
	['global callable declaration', 'function global_f():u32 return 1 end', /function with a u32 parameter or result/],
	['table callable declaration', 'local t={} function t.f():u32 return 1 end', /function with a u32 parameter or result/],
];
for (const [name, source, error] of rejected)
	test(`typed unsigned source rejects ${name}`, () => assert.throws(() => validate(source), error));

test('typed unsigned contexts preserve exact literals in locals, fields, arrays, calls and results', () => {
	const records = validate(`
record cell value:u32 end
struct pair low:u32 high:u32 end
local f=function(x:u32):u32 return x+1 end
local g=function():(u32,u32) return 4294967295,4 end
local a:u32=4294967295
local b=u32(0xffffffff)
local c=cell{value=4294967295}
local items=array<u32>{0,2147483648,4294967295}
local fill=array<u32>(2,4294967295)
local zero=array<u32>(2)
local inline=array<pair>{pair{low=0,high=4294967295}}
items[1]=4294967295
items[2]+=1
a=1
b+=1
local called:u32=f(4294967295)
local high:u32,low:u32=g()
return i32.bits(a),i32.bits(b),i32.bits(c.value),i32.bits(items[1]),i32.bits(fill[1]),i32.bits(zero[1]),i32.bits(inline[1].high),i32.bits(called),i32.bits(high),i32.bits(low)
`);
	const types = new Map(records.ownTypes().map(type => [type.name, type]));
	assert.deepEqual(types.get('array<u32>')!.elementType, {kind:K.U32,name:''});
	assert.equal(types.get('array<u32>')!.stride, 4);
	assert.deepEqual(types.get('array<u32>')!.edges, []);
	assert.deepEqual(types.get('main.cell')!.fields[0].type, {kind:K.U32,name:''});
});

test('unsigned conversions and bit operations preserve concrete source types', () => {
	assert.doesNotThrow(() => validate(`
local a:u32=u32.bits(-1)
local b:i32=i32.bits(a)
local c:u32=f32.bits(f32(a))
local d:f32=f32.from_bits(c)
local n:u32=~a
local m:u32=-a
local shifted:u32=a>>-1
local q:u32=a//2
local r:u32=a%2
local f:f32=a/2
local p:f32=a^2
local positive:u32=u32(b)
local signed:i32=i32(positive)
while a>0 do a-=1 end
return b,d,i32.bits(n),i32.bits(m),i32.bits(shifted),i32.bits(q),i32.bits(r),f,p,signed
`));
});

test('raw u32 codec retains signed word semantics and requires explicit reinterpretation', () => {
	assert.doesNotThrow(() => validate(`local words<const>:*u32=1024 local raw:i32=words[0] local number:u32=u32.bits(raw) words[0]=number return i32.bits(number)`));
	assert.throws(() => validate('local words<const>:*u32=1024 local number:u32=words[0]'), /Expected u32, received i32/);
});

test('a closure may capture unsigned state and expose only a converted dynamic result', () => {
	assert.doesNotThrow(() => validate(`local make=function(seed:u32)
 local state:u32=seed
 return function():i32 state+=1 return i32.bits(state) end
end
local f=make(4294967295)
return f()`));
});

test('imported unsigned fields preserve unsigned callable boundaries without a source type spelling', () => {
	const external: ProgramRecordType = {
		name: 'system/model.counter', descriptorKind: 1, bodyBytes: 24, alignment: 4, stride: 0,
		fields: [{ name: 'value', offset: 0, type: { kind: K.U32, name: '' } }], edges: [], exported: true,
	};
	const source = `import type {counter} from 'system/model'
local owner=counter{value=4294967295}
local read=function() return owner.value end`;
	assert.throws(() => validate(`${source}\nprint(read)`, [external]), /function with a u32 parameter or result/);
	assert.throws(() => validate(`${source}\nprint(owner.value)`, [external]), /unknown or dynamic call/);
	assert.doesNotThrow(() => validate(`${source}\nreturn i32.bits(read())`, [external]));
});
