"""Build the route face from Google Fonts Quicksand[wght].ttf (OFL)."""
from pathlib import Path
from hashlib import sha256
from io import BytesIO
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools import subset

src = Path(sys.argv[1]).read_bytes()
if sha256(src).hexdigest() != '39c9b64223561f56aaff6062a6f04063c4fc86809ad6768722c06614d977e1cc':
    raise ValueError('Unexpected Quicksand source')
face = TTFont(BytesIO(src), recalcTimestamp=False)
instantiateVariableFont(face, {'wght': 500}, inplace=True)
options = subset.Options()
options.name_IDs = ['*']
sub = subset.Subsetter(options=options)
sub.populate(text=' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789')
sub.subset(face)
# Respect the reserved family name while preserving credits and license.
names = face['name']
names.names = [n for n in names.names if n.nameID in (0, 5, 7, 8, 9, 11, 12, 13, 14)]
family = 'GP Route Medium'
for key, value in {1: family, 2: 'Regular', 3: 'GPRouteMedium-1', 4: family, 6: 'GPRouteMedium'}.items():
    names.setName(value, key, 3, 1, 0x409)
face.save(Path(__file__).parent / 'assets/route.ttf')
