"""Reversible DEFLATE bitstream storage using only the Python standard library.

Huffman headers, literal/length symbols, distance symbols, extra bits and final
padding are retained. Rebuilding emits the SAME compressed bytes: it does not
ask zlib to recompress the data. This lets a solid LZMA stream find repetition
hidden by independent gzip/PNG Huffman packing, without changing any evidence.
The small container keeps original PNG chunk boundaries/CRCs and gzip headers.
"""
from __future__ import annotations

import io
import json
import struct
import zipfile

LENGTH_EXTRA=(0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0)
DISTANCE_EXTRA=tuple(0 if i<4 else i//2-1 for i in range(30))
# RFC1951 order, written explicitly to keep the on-disk contract reviewable.
CODE_ORDER=(16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15)


class Bits:
    def __init__(self,data):self.data=data;self.index=0;self.buffer=0;self.bits=0
    @property
    def position(self):return self.index*8-self.bits
    def peek(self,n):
        while self.bits<n and self.index<len(self.data):
            self.buffer|=self.data[self.index]<<self.bits;self.index+=1;self.bits+=8
        return self.buffer&((1<<n)-1)
    def read(self,n):
        result=self.peek(n)
        if self.bits<n:raise ValueError('Truncated DEFLATE bits')
        self.buffer>>=n;self.bits-=n;return result
    def seek(self,position):
        if position>len(self.data)*8:raise ValueError('DEFLATE block exceeds input')
        self.index=position//8;self.buffer=0;self.bits=0
        self.read(position&7)


class OutputBits:
    def __init__(self):self.data=bytearray();self.buffer=0;self.bits=0
    def write(self,value,n):
        self.buffer|=value<<self.bits;self.bits+=n
        while self.bits>=8:
            self.data.append(self.buffer&255);self.buffer>>=8;self.bits-=8
    def raw(self,data,n):
        full,tail=divmod(n,8)
        if not self.bits:self.data.extend(data[:full])
        else:
            for byte in data[:full]:self.write(byte,8)
        if tail:self.write(data[full]&((1<<tail)-1),tail)


def raw_bits(data,start,end):
    if not 0<=start<=end<=len(data)*8:raise ValueError('Invalid raw bit range')
    length=end-start;chunk=data[start//8:(end+7)//8]
    value=(int.from_bytes(chunk,'little')>>(start&7))&((1<<length)-1)
    return value.to_bytes((length+7)//8,'little')


def huffman(lengths):
    maximum=max(lengths,default=0)
    if maximum>15 or any(length<0 for length in lengths):raise ValueError('Invalid Huffman code length')
    if not maximum:return [],0,[(0,0)]*len(lengths)
    counts=[0]*(maximum+1)
    for length in lengths:
        if length:counts[length]+=1
    code=0;next_code=[0]*(maximum+1)
    for length in range(1,maximum+1):
        code=(code+counts[length-1])<<1;next_code[length]=code
    if code+counts[maximum]>(1<<maximum):raise ValueError('Oversubscribed Huffman tree')
    table=[None]*(1<<maximum);encoding=[(0,0)]*len(lengths)
    for symbol,length in enumerate(lengths):
        if not length:continue
        canonical=next_code[length];next_code[length]+=1
        reversed_code=int(f'{canonical:0{length}b}'[::-1],2)
        encoding[symbol]=(reversed_code,length)
        for index in range(reversed_code,len(table),1<<length):table[index]=(symbol,length)
    return table,maximum,encoding


def symbol(bits,tree):
    table,maximum,_=tree
    if not maximum:raise ValueError('Empty Huffman tree used')
    item=table[bits.peek(maximum)]
    if item is None:raise ValueError('Invalid Huffman symbol')
    value,length=item;bits.read(length);return value


def header(bits):
    final=bits.read(1);kind=bits.read(2)
    if kind==0:return final,kind,None,None
    if kind==1:return final,kind,huffman([8]*144+[9]*112+[7]*24+[8]*8),huffman([5]*32)
    if kind!=2:raise ValueError('Reserved DEFLATE block type')
    literals=bits.read(5)+257;distances=bits.read(5)+1;codes=bits.read(4)+4
    if literals>286:raise ValueError('Reserved literal alphabet size')
    lengths=[0]*19
    for code in CODE_ORDER[:codes]:lengths[code]=bits.read(3)
    code_tree=huffman(lengths);decoded=[]
    while len(decoded)<literals+distances:
        value=symbol(bits,code_tree)
        if value<16:decoded.append(value)
        elif value==16:
            if not decoded:raise ValueError('Repeat without previous code')
            decoded.extend([decoded[-1]]*(bits.read(2)+3))
        elif value==17:decoded.extend([0]*(bits.read(3)+3))
        else:decoded.extend([0]*(bits.read(7)+11))
    if len(decoded)!=literals+distances or not decoded[256]:raise ValueError('Invalid dynamic tree lengths')
    return final,kind,huffman(decoded[:literals]),huffman(decoded[literals:])


def pack_deflate(data):
    """Return exact Huffman-header/token storage; no decompression is required."""
    bits=Bits(data);out=bytearray(b'PGD1'+struct.pack('<I',len(data)))
    while True:
        start=bits.position;final,kind,literals,distances=header(bits)
        if kind==0:
            bits.read((-bits.position)&7);length=bits.read(16);inverse=bits.read(16)
            if length^inverse!=65535:raise ValueError('Invalid stored-block length')
            bits.seek(bits.position+length*8);count=bits.position-start
            out.extend(struct.pack('<BI',0,count));out.extend(raw_bits(data,start,bits.position))
        else:
            header_end=bits.position
            commands=bytearray();literal_bytes=bytearray();length_extras=bytearray()
            distance_codes=bytearray();distance_low=bytearray();distance_high=bytearray()
            while True:
                value=symbol(bits,literals)
                if value==256:break
                if value<256:
                    commands.append(0);literal_bytes.append(value);continue
                if value>285:raise ValueError('Reserved DEFLATE length symbol')
                commands.append(value-256)
                extra=bits.read(LENGTH_EXTRA[value-257]);distance=symbol(bits,distances)
                if distance>29:raise ValueError('Reserved DEFLATE distance symbol')
                offset=bits.read(DISTANCE_EXTRA[distance])
                length_extras.append(extra);distance_codes.append(distance)
                distance_low.append(offset&255);distance_high.append(offset>>8)
            count=header_end-start
            out.extend(struct.pack('<BH',1,count));out.extend(raw_bits(data,start,header_end))
            out.extend(struct.pack('<III',len(commands),len(literal_bytes),len(length_extras)))
            for stream in (commands,literal_bytes,length_extras,distance_codes,distance_low,distance_high):out.extend(stream)
        if final:break
    trailing=len(data)*8-bits.position
    if trailing>7:raise ValueError('Bytes after final DEFLATE block')
    out.extend(bytes((2,trailing,bits.read(trailing))))
    return bytes(out)


def unpack_deflate(tape):
    if tape[:4]!=b'PGD1':raise ValueError('Unknown DEFLATE storage')
    size=struct.unpack_from('<I',tape,4)[0];position=8;out=OutputBits();final=False;ended=False
    while position<len(tape):
        tag=tape[position];position+=1
        if tag==2:
            count,value=tape[position:position+2];position+=2
            if not final or count>7 or value>=(1<<count):raise ValueError('Invalid DEFLATE padding')
            out.write(value,count);ended=True;break
        if final:raise ValueError('Block after final DEFLATE block')
        if tag==0:
            count=struct.unpack_from('<I',tape,position)[0];position+=4
            length=(count+7)//8;raw=tape[position:position+length];position+=length
            final=bool(raw[0]&1);out.raw(raw,count)
        elif tag==1:
            count=struct.unpack_from('<H',tape,position)[0];position+=2
            length=(count+7)//8;raw=tape[position:position+length];position+=length
            parser=Bits(raw);final,kind,literals,distances=header(parser)
            if kind not in (1,2) or parser.position!=count:raise ValueError('Changed DEFLATE header')
            out.raw(raw,count)
            count,literal_count,match_count=struct.unpack_from('<III',tape,position);position+=12
            if count!=literal_count+match_count:raise ValueError('Invalid token counts')
            commands=tape[position:position+count];position+=count
            literal_bytes=tape[position:position+literal_count];position+=literal_count
            length_extras=tape[position:position+match_count];position+=match_count
            distance_codes=tape[position:position+match_count];position+=match_count
            distance_low=tape[position:position+match_count];position+=match_count
            distance_high=tape[position:position+match_count];position+=match_count
            literal_index=match_index=0
            for command in commands:
                if command>29:raise ValueError('Invalid length token')
                if command==0:
                    value=literal_bytes[literal_index];literal_index+=1
                else:value=256+command
                encoded,bits=literals[2][value]
                if not bits:raise ValueError('Missing literal code')
                out.write(encoded,bits)
                if command==0:continue
                distance=distance_codes[match_index]
                if distance>29:raise ValueError('Invalid distance token')
                offset=distance_low[match_index]|(distance_high[match_index]<<8)
                if length_extras[match_index]>=(1<<LENGTH_EXTRA[value-257]) or offset>=(1<<DISTANCE_EXTRA[distance]):
                    raise ValueError('Invalid token extra bits')
                out.write(length_extras[match_index],LENGTH_EXTRA[value-257]);encoded,bits=distances[2][distance]
                if not bits:raise ValueError('Missing distance code')
                out.write(encoded,bits);out.write(offset,DISTANCE_EXTRA[distance]);match_index+=1
            if (literal_index,match_index)!=(literal_count,match_count):raise ValueError('Incomplete token columns')
            out.write(*literals[2][256])
        else:raise ValueError('Unknown DEFLATE block storage')
    if not ended or position!=len(tape) or out.bits or len(out.data)!=size:raise ValueError('Wrong reconstructed DEFLATE size')
    return bytes(out.data)


def compressed_spans(data,name):
    """Find original DEFLATE streams without modifying container headers/CRCs."""
    if name.endswith('.png') and data[:8]==b'\x89PNG\r\n\x1a\n':
        offset=8;spans=[]
        while offset<len(data):
            size=int.from_bytes(data[offset:offset+4],'big');kind=data[offset+4:offset+8]
            if offset+size+12>len(data):raise ValueError('Truncated PNG chunk')
            if kind==b'IDAT':spans.append([offset+8,size])
            offset+=size+12
        stream=b''.join(data[p:p+n] for p,n in spans)
        if spans and len(stream)>=6 and stream[0]&15==8 and not stream[1]&32:
            return [{'spans':spans,'prefix':stream[:2].hex(),'suffix':stream[-4:].hex()}]
    if name.endswith('.gz') and data[:3]==b'\x1f\x8b\x08':
        flags=data[3];offset=10
        if flags&4:offset+=2+int.from_bytes(data[offset:offset+2],'little')
        for flag in (8,16):
            if flags&flag:offset=data.index(0,offset)+1
        if flags&2:offset+=2
        return [{'spans':[[offset,len(data)-offset-8]],'prefix':'','suffix':''}]
    if name.endswith('.zip'):
        streams=[]
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            for entry in archive.infolist():
                if entry.compress_type!=zipfile.ZIP_DEFLATED or entry.flag_bits&1:continue
                offset=entry.header_offset
                name_len,extra_len=struct.unpack_from('<HH',data,offset+26)
                streams.append({'spans':[[offset+30+name_len+extra_len,entry.compress_size]],'prefix':'','suffix':''})
        return streams
    return []


def pack_file(data,name):
    streams=compressed_spans(data,name)
    if not streams:return None
    removed=sorted((p,n) for stream in streams for p,n in stream['spans']);cursor=0;scaffold=bytearray()
    for offset,size in removed:
        if offset<cursor or offset+size>len(data):raise ValueError('Overlapping compressed spans')
        scaffold.extend(data[cursor:offset]);cursor=offset+size
    scaffold.extend(data[cursor:])
    recipe=json.dumps({'size':len(data),'streams':streams},separators=(',',':')).encode()
    out=bytearray(b'PGF1'+struct.pack('<IQ',len(recipe),len(scaffold))+recipe+scaffold)
    for stream in streams:
        packed=b''.join(data[p:p+n] for p,n in stream['spans']);prefix=bytes.fromhex(stream['prefix']);suffix=bytes.fromhex(stream['suffix'])
        raw=packed[len(prefix):len(packed)-len(suffix) if suffix else len(packed)]
        tape=pack_deflate(raw);out.extend(struct.pack('<Q',len(tape)));out.extend(tape)
    return bytes(out)


def unpack_file(data):
    if data[:4]!=b'PGF1':raise ValueError('Unknown compressed-file storage')
    json_size,scaffold_size=struct.unpack_from('<IQ',data,4);position=16
    recipe=json.loads(data[position:position+json_size]);position+=json_size
    scaffold=data[position:position+scaffold_size];position+=scaffold_size;parts=[]
    for stream in recipe['streams']:
        size=struct.unpack_from('<Q',data,position)[0];position+=8
        packed=bytes.fromhex(stream['prefix'])+unpack_deflate(data[position:position+size])+bytes.fromhex(stream['suffix']);position+=size
        cursor=0
        for offset,length in stream['spans']:
            parts.append((offset,packed[cursor:cursor+length]));cursor+=length
        if cursor!=len(packed):raise ValueError('Compressed span lengths differ')
    if position!=len(data):raise ValueError('Extra compressed-file storage bytes')
    result=bytearray();cursor=0
    for offset,part in sorted(parts):
        length=offset-len(result)
        if length<0:raise ValueError('Overlapping restored spans')
        result.extend(scaffold[cursor:cursor+length]);cursor+=length;result.extend(part)
    result.extend(scaffold[cursor:])
    if len(result)!=recipe['size']:raise ValueError('Restored file length differs')
    return bytes(result)
