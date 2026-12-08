"""Makes the fallback fonts in server/fonts/ from their upstream files, in a shape pdf-lib can embed.

pdf-lib's font subsetter (@pdf-lib/fontkit) writes the subset's glyph offsets halved, so a glyph whose data has an
odd length shifts the next one by a byte: that glyph comes out blank. Each glyph's data is padded to a multiple
of 4 bytes here. A variable font is pinned to its regular weight, which halves its size.

  python3 -m venv .venv && .venv/bin/pip install fonttools==4.55.3
  .venv/bin/python tools/fonts/prepare.py DroidSansFallback.ttf server/fonts/droid-sans-fallback.ttf
  .venv/bin/python tools/fonts/prepare.py 'NotoEmoji[wght].ttf' server/fonts/noto-emoji.ttf

Sources: DroidSansFallback.ttf from the Android Open Source Project (Debian's fonts-droid-fallback; the "Full"
variant lacks Hangul), NotoEmoji[wght].ttf from github.com/google/fonts (ofl/notoemoji).
"""
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

src, dst = sys.argv[1:3]
font = TTFont(src)
if 'fvar' in font:
    font = instancer.instantiateVariableFont(font, {'wght': 400})
font['glyf'].padding = 4
font.save(dst)
