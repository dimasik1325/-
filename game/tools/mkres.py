import struct
sizes = [16,32,48,64,128,256]
import os
HERE = os.path.dirname(os.path.abspath(__file__))
pngs = {s: open(os.path.join(HERE, '..', 'native', f'ico{s}.png'), 'rb').read() for s in sizes}
def pad4(b): return b + b'\x00' * ((4 - len(b) % 4) % 4)

def entry(rtype, name, data):
    ds = len(data)
    hdr = struct.pack('<IIIIIHHII', ds, 32, rtype, name, 0, 0x1030, 0x0409, 0, 0)
    return struct.pack('<II', ds, 32) + hdr + data

out = b''
for i, s in enumerate(sizes, start=1):
    out += entry(3, i, pad4(pngs[s]))
grp = struct.pack('<HHH', 0, 1, len(sizes))
for i, s in enumerate(sizes, start=1):
    grp += struct.pack('<BBBBHHIH', s % 256, s % 256, 0, 0, 1, 32, len(pngs[s]), i)
out += entry(14, 1, pad4(grp))

# version info (RT_VERSION = 16, name 1)
def pad4s(b): return b + b'\x00' * ((4 - len(b) % 4) % 4)
def block(key, value=b'', wValueLength=0, wType=0, children=b''):
    kz = key.encode('utf-16-le') + b'\x00\x00'
    body = pad4s(kz + pad4s(value) + children) if value or children else kz
    total = 6 + len(body)
    return struct.pack('<HHH', total, wValueLength, wType) + body

fixed = struct.pack('<IIIIIIIIIIIII', 0xFEEF04BD, 0x00010000, 0x00010000, 0x00010000,
                    1, 0, 0x00040004, 1, 1, 0, 0, 1, 1)
kv = [('CompanyName','DEAD ZONE'),('FileDescription','DEAD ZONE - zombie survival FPS'),
      ('FileVersion','1.3.0'),('InternalName','DeadZone'),('OriginalFilename','DeadZone.exe'),
      ('ProductName','DEAD ZONE'),('ProductVersion','1.3.0')]
strings = b''
for k, v in kv:
    kz = pad4s((k+'\x00').encode('utf-16-le'))
    vz = pad4s((v+'\x00').encode('utf-16-le'))
    body = kz + vz
    strings += struct.pack('<HHH', 6+len(body), len(v)+1, 1) + body
lang = '040904B0'.encode('utf-16-le') + b'\x00\x00'
sfi_body = pad4s(lang + strings)
sfi = struct.pack('<HHH', 6+len(sfi_body), 0, 1) + sfi_body
vfi_body = pad4s(struct.pack('<HH', 0x0409, 1200))
vfi = struct.pack('<HHH', 6+len(vfi_body), 0, 1) + vfi_body
root_body = pad4s(fixed + sfi + vfi)
vs = struct.pack('<HHH', 6+len('VS_VERSION_INFO'.encode('utf-16-le')+b'\x00\x00')+len(root_body),
                 len(fixed), 0) + 'VS_VERSION_INFO'.encode('utf-16-le')+b'\x00\x00' + root_body
out += entry(16, 1, pad4s(vs))
os.makedirs('/tmp/build', exist_ok=True)
open('/tmp/build/appres.res','wb').write(out)
print('res', len(out))
