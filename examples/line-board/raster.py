"""Rasterize SDK-generated SVG pages in Chrome. The reference bitmap is never an input."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
folder=Path(sys.argv[1] if len(sys.argv)>1 else 'out')
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome',headless=True)
    page=b.new_page(viewport={'width':1400,'height':5500},device_scale_factor=1)
    def draw(sources,height):
        page.set_content('<style>body{margin:0}main{display:flex;gap:8px;background:#dae0e4;width:max-content}img{display:block}</style><main></main>')
        for source in sources:
            page.evaluate("""async ([svg,h])=>{
              const img=new Image()
              const [,,x,y]=svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number)
              img.height=h||Math.round(y*120/25400)
              img.width=h?Math.round(h*x/y):Math.round(x*120/25400)
              img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
              await img.decode()
              document.querySelector('main').append(img)
            }""",[source.read_text(encoding='utf8'),height])
        return page.locator('main')
    for f in sorted(folder.glob('*.svg')):
        draw([f],0).screenshot(path=f.with_suffix('.png'))
    if (folder/'reference.svg').exists() and (folder/'demo.svg').exists():
        draw([folder/'reference.svg',folder/'demo.svg'],1490).screenshot(path=folder/'compare.png')
    if (folder/'demo-156x1104.svg').exists():
        draw([folder/('demo-'+s+'.svg') for s in ['156x1104','195x920','234x736']],1240).screenshot(path=folder/'formats.png')
    b.close()
