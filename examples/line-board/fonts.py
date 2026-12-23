"""Optional offline font rebuild. Requires fontTools 4.63 and the pinned Noto Sans SC variable source."""
import hashlib, io, json, sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

base=Path(__file__).resolve().parent
src=Path(sys.argv[1]) if len(sys.argv)>1 else base/'../../out/font-work/notosanssc.ttf'
assert hashlib.sha256(src.read_bytes()).hexdigest()=='a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da'
chars=set('开往服务时间票价元（）：线路行驶方向为站点由上至下市交通运输局小时服务热线①②③④⑤')
for data in sorted(base.glob('*.data.json')):
    chars.update(json.dumps(json.loads(data.read_text(encoding='utf8')),ensure_ascii=False))
chars.update(chr(i) for i in range(32,127))
font=TTFont(src,recalcTimestamp=False)
opts=subset.Options()
opts.layout_features=[]
opts.hinting=False
sub=subset.Subsetter(options=opts)
sub.populate(text=''.join(sorted(chars)))
sub.subset(font)
buf=io.BytesIO()
font.save(buf)
for name,weight in [('regular',400),('bold',600)]:
    f=TTFont(io.BytesIO(buf.getvalue()),recalcTimestamp=False)
    instantiateVariableFont(f,{'wght':weight},inplace=True)
    f.save(base/'assets'/(name+'.ttf'))
