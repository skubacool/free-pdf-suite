Third-party libraries used by the studios, unmodified, with their licences and sources.

mediabunny.js        Mediabunny 1.66.8               MPL-2.0      https://github.com/Vanilagy/mediabunny
mediabunny-mp3.js    @mediabunny/mp3-encoder 1.66.8  MPL-2.0      (contains LAME, LGPL-2.0-or-later, https://lame.sourceforge.io)
mediabunny-aac.js    @mediabunny/aac-encoder 1.66.8  MPL-2.0      (contains FFmpeg libavcodec, LGPL-2.1-or-later, https://ffmpeg.org)
fabric.js            Fabric.js 7.4.0                 MIT          https://github.com/fabricjs/fabric.js
imagetracer.js       ImageTracer.js 1.2.6            Unlicense    https://github.com/jankovicsandras/imagetracerjs
gifenc.mjs           gifenc 1.0.3                    MIT          https://github.com/mattdesl/gifenc

squoosh/             jSquash builds of the Squoosh image encoders, Apache-2.0 (squoosh/LICENSE.txt)
                     https://github.com/jamsinclair/jSquash
                     jpeg 1.6.0 (MozJPEG, BSD-3-Clause and IJG), webp 1.5.0 (libwebp, BSD-3-Clause),
                     avif 2.1.1 (libavif and libaom, BSD-2-Clause), oxipng 2.3.0 (OxiPNG, MIT)

zxing/               zxing-wasm 3.1.9 (reader)       MIT          https://github.com/Sec-ant/zxing-wasm
                     contains zxing-cpp, Apache-2.0
xlsx/                SheetJS Community Edition       Apache-2.0   https://sheetjs.com (xlsx/LICENSE.txt)

models/              U-2-Netp (background remover)   Apache-2.0   https://github.com/xuebinqin/U-2-Net (models/LICENSE.txt)

npm/                 Libraries the tools load, fetched by tools/vendor_libs.py, each with its licence in its folder
tessdata/            Tesseract language data (Thai, English), Apache-2.0
fonts/               Noto Sans Arabic, Hebrew, Devanagari, SC (Chinese, Japanese) and KR, SIL Open Font License

Loaded from public networks only when the tool is used:
Google fonts that are not in /fonts, from jsDelivr
Background remover   ormbg model ("Best edges")      Apache-2.0   https://huggingface.co/schirrmacher/ormbg

Built into our own scripts: JsBarcode 3.12.3 (MIT), qrcode-generator 2.0.4 (MIT).
Icons in /assets/icons.svg: Lucide 1.96.0 (ISC, https://lucide.dev).

Source code for each version is on npm (https://www.npmjs.com) under the package names above.
