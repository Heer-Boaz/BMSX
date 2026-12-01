module<entry>
bss phase:u32
bss result:u32[14]
bss inspected:u32[4]
data index:i32=2
record leaf x:i32 end
struct slot x:i32 child:leaf? dynamic:value end
local child=leaf{x=43}
local at=*index
*phase = 1
local scalar=buffer<i32>(8)
local original=scalar.data
inspected[0]=blua32.payload(box(scalar))
*phase = 2
buffer.resize(scalar,32,7)
local grown=scalar.data
*phase = 3
scalar.data[at]=11
local read=scalar.data[at]
*phase = 4
buffer.resize(scalar,4)
*phase = 5
local refs=buffer<leaf?>{child,nil}
local old_refs=refs.data
inspected[1]=blua32.payload(box(refs))
*phase = 6
buffer.resize(refs,1024,child)
*phase = 7
refs.data[at]=child
local observed=unbox<leaf>(box(refs.data[at])).x
*phase = 8
local inline=buffer<slot>{slot{x=13,child=child,dynamic=box(refs)}}
local old_inline=inline.data
inspected[2]=blua32.payload(box(inline))
*phase = 9
buffer.resize(inline,4,slot{x=17,child=child,dynamic=box(old_refs)})
*phase = 10
collectgarbage('collect')
result[0],result[1],result[2],result[3]=#original,original[2],#grown,grown[32]
result[4],result[5],result[6],result[7]=read,i32(scalar.length),observed,i32(refs.length)
result[8],result[9],result[10]=#old_refs,#old_inline,inline.data[4].x
result[11],result[12],result[13]=old_inline[1].x,unbox<leaf>(box(inline.data[4].child)).x,unbox<buffer<leaf?>>(inline.data[1].dynamic).data[1024]==child and 1 or 0
*phase = 11
halt_until_irq
