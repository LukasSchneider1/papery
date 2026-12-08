# Third-party software in Papery

Papery itself is MIT licensed (see `LICENSE`). It ships the following third-party parts, each under its own license. The license texts are next to the files, or in `node_modules/<package>/LICENSE` of the Docker image.

## In the browser (`web/`)

| Part | Version | License | Where |
|---|---|---|---|
| PDF.js (Mozilla) | 4.10.38 | Apache-2.0 | `web/vendor/pdfjs-4.10.38/` (`LICENSE`) |
| PDF.js CMaps (Adobe) | with PDF.js | BSD-3-Clause | `web/vendor/pdfjs-4.10.38/cmaps/` |
| Foxit fonts (PDFium) | with PDF.js | BSD-3-Clause | `web/vendor/pdfjs-4.10.38/standard_fonts/LICENSE_FOXIT` |
| Liberation Sans | with PDF.js | SIL OFL 1.1 | `web/vendor/pdfjs-4.10.38/standard_fonts/LICENSE_LIBERATION` |
| qrcode-generator (Kazuhiko Arase) | 1.4.4 | MIT | header of `web/vendor/qrcode-generator-1.4.4.js` |
| Schibsted Grotesk | | SIL OFL 1.1 | `web/assets/fonts/OFL-schibstedgrotesk.txt` |
| Spline Sans Mono | | SIL OFL 1.1 | `web/assets/fonts/OFL-splinesansmono.txt` |
| Caveat | | SIL OFL 1.1 | `web/assets/fonts/OFL-caveat.txt` |

"QR Code" is a registered trademark of DENSO WAVE INCORPORATED.

The fonts may be bundled and redistributed with Papery, but not sold on their own (SIL OFL 1.1).

## On the server (npm, installed in the Docker image)

| Package | Version | License |
|---|---|---|
| pdf-lib (Andrew Dillon) | 1.17.1 | MIT |
| @pdf-lib/standard-fonts | 1.0.0 | MIT |
| @pdf-lib/upng | 1.0.1 | MIT |
| @pdf-lib/fontkit (Devon Govett, Andrew Dillon) | 1.1.1 | MIT |
| pako (Vitaly Puzrin, Andrei Tuputcyn) | 1.0.11 | MIT and Zlib |
| tslib (Microsoft) | 1.14.1 | 0BSD |

@pdf-lib/fontkit ships as one bundled file that also contains: restructure, unicode-properties, unicode-trie,
tiny-inflate, brotli (decoder), dfa, clone, deep-equal, base64-js, buffer (MIT) and ieee754 (BSD-3-Clause, notice below). The package itself has no license file; its license is MIT as stated in its `package.json` and README.

## Fonts for the server's PDFs (`server/fonts/`)

| Font | License | Where |
|---|---|---|
| Schibsted Grotesk, Spline Sans Mono, Caveat (the editor's fonts, converted to static TrueType at weight 400) | SIL OFL 1.1 | `server/fonts/OFL-*.txt` |
| DejaVu Sans 2.37 (fallback for Greek, Cyrillic, symbols) | Bitstream Vera license, DejaVu changes public domain | `server/fonts/LICENSE-dejavu.txt` |
| Droid Sans Fallback (Android Open Source Project; fallback for Chinese, Japanese, Korean; glyph data padded by `tools/fonts/prepare.py`, outlines unchanged) | Apache-2.0 | `server/fonts/LICENSE-droid.txt` |
| Noto Emoji (monochrome; fallback for emoji; pinned to its regular weight and padded by `tools/fonts/prepare.py`) | SIL OFL 1.1 | `server/fonts/OFL-notoemoji.txt` |

### ieee754 (bundled in @pdf-lib/fontkit)

Copyright 2008 Fair Oaks Labs, Inc.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that
the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the
   following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the
   following disclaimer in the documentation and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote
   products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE
USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
