import struct, pefile, sys

src = sys.argv[1]; dst = sys.argv[2]; resfile = sys.argv[3] if len(sys.argv) > 3 else '/tmp/build/appres.res'
res = open(resfile,'rb').read()
entries=[]; i=0
while i < len(res):
    ds,hs = struct.unpack_from('<II', res, i)
    body = i + 8
    rtype, name = struct.unpack_from('<II', res, body+8)
    data = res[body+hs: body+hs+ds]
    entries.append({'type':rtype,'name':name,'data':data})
    i = body + hs + ds + ((4 - (hs+ds) % 4) % 4 if False else 0)
print('resources:', [(e['type'],e['name'],len(e['data'])) for e in entries])

def align(b,a=4): return b + b'\x00'*((a-len(b)%a)%a)
names={}
for e in entries: names.setdefault(e['type'],[]).append(e)
types=sorted(names.keys())
pos=0
root_off=0; pos=16+8*len(types)
type_dir_off={t: (pos:=pos) for t in []}
type_dir_off={}
for t in types:
    type_dir_off[t]=pos; pos+=16+8*len(names[t])
name_dir_off={}
for t in types:
    for e in sorted(names[t], key=lambda x:x['name']):
        name_dir_off[(t,e['name'])]=pos; pos+=16+8
data_entry_off={}
for t in types:
    for e in sorted(names[t], key=lambda x:x['name']):
        data_entry_off[(t,e['name'])]=pos; pos+=16
blob_off={}
for t in types:
    for e in sorted(names[t], key=lambda x:x['name']):
        blob_off[(t,e['name'])]=pos; pos+=len(align(e['data']))
total=pos
buf=bytearray(total)
struct.pack_into('<IIHHHH', buf, 0, 0,0,0,0,0,len(types))
for idx,t in enumerate(types):
    struct.pack_into('<II', buf, 16+8*idx, t, 0x80000000|type_dir_off[t])
for t in types:
    lst=sorted(names[t], key=lambda x:x['name']); o=type_dir_off[t]
    struct.pack_into('<IIHHHH', buf, o, 0,0,0,0,0,len(lst))
    for idx,e in enumerate(lst):
        struct.pack_into('<II', buf, o+16+8*idx, e['name'], 0x80000000|name_dir_off[(t,e['name'])])
for t in types:
    for e in names[t]:
        o=name_dir_off[(t,e['name'])]
        struct.pack_into('<IIHHHH', buf, o, 0,0,0,0,0,1)
        struct.pack_into('<II', buf, o+16, 0x0409, data_entry_off[(t,e['name'])])
    # data entries
    for e in names[t]:
        de=data_entry_off[(t,e['name'])]
        struct.pack_into('<IIII', buf, de, blob_off[(t,e['name'])], len(e['data']), 0, 0)
        bo=blob_off[(t,e['name'])]
        buf[bo:bo+len(e['data'])]=e['data']
rsrc=bytes(buf)

raw=bytearray(open(src,'rb').read())
pe=pefile.PE(src, fast_load=True)
opts_off = struct.unpack_from('<I', raw, 0x3c)[0] + 24
magic2 = struct.unpack_from('<H', raw, opts_off)[0]
dd_off = opts_off + (96 if magic2 == 0x10b else 112)
e_lfanew=struct.unpack_from('<I', raw, 0x3c)[0]
num_sections=struct.unpack_from('<H', raw, e_lfanew+6)[0]
opt_size=struct.unpack_from('<H', raw, e_lfanew+20)[0]
hdr_off=e_lfanew+24+opt_size
sections=[]
for i in range(num_sections):
    o=hdr_off+i*40
    nm=raw[o:o+8].rstrip(b'\x00')
    vsz,va,rsz,rptr = struct.unpack_from('<IIII', raw, o+8)
    sections.append((nm,o,vsz,va,rsz,rptr))
print('sections:', [s[0] for s in sections])
sec_align=struct.unpack_from('<I', raw, e_lfanew+24+32)[0]
file_align=struct.unpack_from('<I', raw, e_lfanew+24+36)[0]
def al(v,a): return (v+a-1)//a*a

existing=[s for s in sections if s[0]==b'.rsrc']
last=sections[-1] if not existing else sections[-1]
new_va = al(max(s[3]+max(s[2],s[4]) for s in sections if s[0]!=b'.rsrc'), sec_align)
raw_off = al(len(raw), file_align)
raw_rsz = al(len(rsrc), file_align)
raw += b'\x00'*(raw_off-len(raw))
raw += rsrc + b'\x00'*(raw_rsz-len(rsrc))

if existing:
    o=existing[0][1]
else:
    first_raw=min(s[5] for s in sections)
    o=hdr_off+num_sections*40
    assert o+40 <= first_raw, ('no header room', o, first_raw)
    struct.pack_into('<H', raw, e_lfanew+6, num_sections+1)
struct.pack_into('<8sIIIIIIHHI', raw, o, b'.rsrc\x00\x00\x00', len(rsrc), new_va, raw_rsz, raw_off, 0,0,0,0, 0x40000040)
dd = dd_off + 8*2
struct.pack_into('<II', raw, dd, new_va, len(rsrc))
soi_off = e_lfanew+24+56
struct.pack_into('<I', raw, soi_off, al(new_va+len(rsrc), sec_align))
open(dst,'wb').write(bytes(raw))
print('done', dst, len(raw))
