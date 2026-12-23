"""Compare region positions with an optional reference PNG. Requires Pillow and NumPy."""
from pathlib import Path
from PIL import Image
import numpy as np,json,sys
out=Path(sys.argv[2])
def inspect(path):
    image=Image.open(path)
    im=np.array(image.convert('RGB'),dtype=int)
    def bands(x,y,r,b,background):
        mask=np.max(abs(im[y:b,x:r]-background),axis=2)>40
        result=[]
        for a,z in np.where(np.diff(np.r_[False,mask.any(1),False]))[0].reshape(-1,2):
            if z-a>5:
                xs=np.where(mask[a:z].any(0))[0]
                result.append([int(v) for v in (x+xs[0],y+a,x+xs[-1]+1,y+z)])
        return result
    return dict(pixels=image.size,header=bands(0,0,921,730,255),rows=bands(160,760,780,4195,[1,84,164]),footer=bands(0,4200,921,4346,[255,240,0]))
s=inspect(sys.argv[1])
d=inspect(out/'reference.png')
assert len(s['rows'])==len(d['rows'])==28
a,b=[np.asarray(z['rows'])[:,[1,3]].mean(axis=1) for z in [s,d]]
rep=dict(measurement="Bounding boxes in source pixels [left, top, rightExclusive, bottomExclusive]. Text region x=160..779, per-channel difference >40 against field. Highlight measured as full band.",reference=s,reconstructed=d,maxStationCenterDeltaPx=float(max(abs(a-b))),meanStationCenterDeltaPx=float(np.mean(abs(a-b))))
print(s['header'],d['header'],d['rows'][10],d['footer'],rep['maxStationCenterDeltaPx'],rep['meanStationCenterDeltaPx'])
(out/'geometry.json').write_text(json.dumps(rep,indent=2),encoding='utf8')
