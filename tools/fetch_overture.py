"""Overture Maps（OpenStreetMap由来）からロンドンとニューヨークの線路を取り出して RAW/osm-overture に保存する。要 pyarrow。"""
import os,time,json,gzip,struct,collections
from common import RAW
from concurrent.futures import ThreadPoolExecutor
import pyarrow.fs as fs, pyarrow.parquet as pq, pyarrow.compute as pc
R='overturemaps-us-west-2/release/2026-12-16.0/theme=transportation/type=segment/'
B={'london':(-0.56,51.1,0.37,51.8),'ny':(-74.25,40.5,-73.6,41.05)}
s=fs.S3FileSystem(anonymous=True,region='us-west-2',proxy_options=os.environ.get('HTTPS_PROXY'))
fl=[f.path for f in s.get_file_info(fs.FileSelector(R)) if f.is_file];t0=time.time()
def scan(p):
    f=pq.ParquetFile(s.open_input_file(p));md=f.metadata;ix={md.schema.column(i).path:i for i in range(md.num_columns)};o=[]
    for g in range(md.num_row_groups):
        st=[md.row_group(g).column(ix['bbox.'+k]).statistics for k in('xmin','xmax','ymin','ymax')]
        for n,(a,b,c,d) in B.items():
            if st[0].min<=c and st[1].max>=a and st[2].min<=d and st[3].max>=b: o.append((n,p,g))
    return o
with ThreadPoolExecutor(24) as e: J=[x for r in e.map(scan,fl) for x in r]
print(len(J),time.time()-t0,flush=True)
def wkb(b):
    e='<' if b[0]==1 else '>';n=struct.unpack(e+'I',b[5:9])[0];v=struct.unpack(e+f'{2*n}d',b[9:9+16*n]);return [[round(v[i],6),round(v[i+1],6)] for i in range(0,2*n,2)]
def rd(j):
    n,p,g=j;f=pq.ParquetFile(s.open_input_file(p));a,b,c,d=B[n]
    t=f.read_row_group(g,columns=['subtype','class','names','rail_flags','geometry','bbox','routes','id'])
    t=t.filter(pc.equal(t['subtype'],'rail'));o=[]
    for r in t.to_pylist():
        x=r['bbox']
        if x['xmin']<=c and x['xmax']>=a and x['ymin']<=d and x['ymax']>=b: o.append((n,{'c':r['class'],'n':(r['names'] or {}).get('primary'),'r':[(q.get('name'),q.get('ref'),q.get('network')) for q in r['routes'] or []],'g':wkb(r['geometry'])}))
    return o
out=collections.defaultdict(list)
with ThreadPoolExecutor(8) as e:
    for r in e.map(rd,J):
        for n,x in r: out[n].append(x)
for n,v in out.items():
    json.dump(v,gzip.open(f'{RAW}/osm-overture/{n}_rail.json.gz','wt'));print(n,len(v),collections.Counter(x['c'] for x in v).most_common(6))
print(time.time()-t0)
