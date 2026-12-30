"""Copy the open-source libraries the tools load into assets/vendor/npm/, so visitors get them from upmypdf.com.
Each package is fetched at a fixed version from the npm registry (npm checks its integrity); its licence goes with it.
Run from the repo root:  python -X utf8 tools/vendor_libs.py"""
import os, shutil, subprocess, sys, tarfile, tempfile

OUT = 'assets/vendor/npm'
ORT_WEB = '1.31.0-dev.20260914-8d85527a0'   # the runtime @huggingface/transformers 4.3.2 asks for
PACKAGES = {
    'pdf-lib@1.17.1': ['dist/pdf-lib.min.js'],
    '@cantoo/pdf-lib@2.11.1': ['dist/pdf-lib.min.js'],
    '@pdf-lib/fontkit@1.1.1': ['dist/fontkit.umd.min.js'],
    'pdfjs-dist@4.10.38': ['build/pdf.min.mjs', 'build/pdf.worker.min.mjs'],
    'pdfjs-dist@3.11.174': ['build/pdf.min.js', 'build/pdf.worker.min.js'],
    'jszip@3.10.1': ['dist/jszip.min.js'],
    'mammoth@1.6.0': ['mammoth.browser.min.js'],
    'marked@4.3.0': ['marked.min.js'],
    'xlsx@0.18.5': ['dist/xlsx.full.min.js'],
    'pptxgenjs@3.12.0': ['dist/pptxgen.bundle.js'],
    'utif@3.1.0': ['UTIF.js'],
    'heic2any@0.0.4': ['dist/heic2any.min.js'],
    'qrcode@1.4.4': ['build/qrcode.min.js'],
    'node-forge@1.3.1': ['dist/forge.min.js'],
    'diff@5.2.0': ['dist/diff.min.js'],
    'upng-js@2.1.0': ['UPNG.js'],
    'pako@1.0.11': ['dist/pako.min.js'],
    'harfbuzzjs@1.6.4': ['dist/harfbuzz-subset.wasm'],   # trims the big fonts before they go into a PDF
    'regenerator-runtime@0.14.1': ['runtime.js'],
    'tesseract.js@5.1.1': ['dist/tesseract.min.js', 'dist/worker.min.js'],
    'tesseract.js-core@5.1.1': ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
    'onnxruntime-web@1.20.1': ['dist/ort.wasm.min.mjs', 'dist/ort-wasm-simd-threaded.mjs', 'dist/ort-wasm-simd-threaded.wasm'],
    '@huggingface/transformers@4.3.2': ['dist/transformers.min.js'],
    f'onnxruntime-web@{ORT_WEB}': ['dist/ort-wasm-simd-threaded.asyncify.mjs', 'dist/ort-wasm-simd-threaded.asyncify.wasm',
                                   'dist/ort-wasm-simd-threaded.mjs', 'dist/ort-wasm-simd-threaded.wasm'],   # the second pair is Safari's
}

# single files that live outside the npm/ folder: (package, file inside it) -> where it goes
FLAT = {
    ('@tesseract.js-data/eng@1.0.0', '4.0.0_best_int/eng.traineddata.gz'): 'assets/vendor/tessdata/eng.traineddata.gz',
    ('@tesseract.js-data/tha@1.0.0', '4.0.0_best_int/tha.traineddata.gz'): 'assets/vendor/tessdata/tha.traineddata.gz',
    ('@tesseract.js-data/chi_sim@1.0.0', '4.0.0_best_int/chi_sim.traineddata.gz'): 'assets/vendor/tessdata/chi_sim.traineddata.gz',
    ('@tesseract.js-data/chi_tra@1.0.0', '4.0.0_best_int/chi_tra.traineddata.gz'): 'assets/vendor/tessdata/chi_tra.traineddata.gz',
    ('@tesseract.js-data/jpn@1.0.0', '4.0.0_best_int/jpn.traineddata.gz'): 'assets/vendor/tessdata/jpn.traineddata.gz',
    ('@tesseract.js-data/kor@1.0.0', '4.0.0_best_int/kor.traineddata.gz'): 'assets/vendor/tessdata/kor.traineddata.gz',
    ('@tesseract.js-data/deu@1.0.0', '4.0.0_best_int/deu.traineddata.gz'): 'assets/vendor/tessdata/deu.traineddata.gz',
    ('@tesseract.js-data/fra@1.0.0', '4.0.0_best_int/fra.traineddata.gz'): 'assets/vendor/tessdata/fra.traineddata.gz',
    ('@tesseract.js-data/spa@1.0.0', '4.0.0_best_int/spa.traineddata.gz'): 'assets/vendor/tessdata/spa.traineddata.gz',
    ('@tesseract.js-data/por@1.0.0', '4.0.0_best_int/por.traineddata.gz'): 'assets/vendor/tessdata/por.traineddata.gz',
    ('@tesseract.js-data/ind@1.0.0', '4.0.0_best_int/ind.traineddata.gz'): 'assets/vendor/tessdata/ind.traineddata.gz',
    ('@tesseract.js-data/vie@1.0.0', '4.0.0_best_int/vie.traineddata.gz'): 'assets/vendor/tessdata/vie.traineddata.gz',
    ('@expo-google-fonts/noto-sans-arabic@0.4.3', '400Regular/NotoSansArabic_400Regular.ttf'): 'assets/vendor/fonts/NotoSansArabic_400Regular.ttf',
    ('@expo-google-fonts/noto-sans-hebrew@0.4.1', '400Regular/NotoSansHebrew_400Regular.ttf'): 'assets/vendor/fonts/NotoSansHebrew_400Regular.ttf',
    # TrueType, not the OpenType original: pdf-lib cannot index that format and the letters came out blank
    ('@expo-google-fonts/noto-sans-sc@0.4.4', '400Regular/NotoSansSC_400Regular.ttf'): 'assets/vendor/fonts/NotoSansSC_400Regular.ttf',
    ('@expo-google-fonts/noto-sans-kr@0.4.4', '400Regular/NotoSansKR_400Regular.ttf'): 'assets/vendor/fonts/NotoSansKR_400Regular.ttf',
    ('@expo-google-fonts/noto-sans-devanagari@0.4.2', '400Regular/NotoSansDevanagari_400Regular.ttf'): 'assets/vendor/fonts/NotoSansDevanagari_400Regular.ttf',
}
def fetch(npm, spec, tmp):
    name = subprocess.run([npm, 'pack', spec, '--silent', '--pack-destination', tmp], capture_output=True, text=True, check=True).stdout.strip().split('\n')[-1]
    with tarfile.open(os.path.join(tmp, name)) as tar:
        return {m.name.split('/', 1)[1]: tar.extractfile(m).read() for m in tar.getmembers() if m.isfile()}


def put(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as out: out.write(data)


def main():
    npm = shutil.which('npm')
    with tempfile.TemporaryDirectory() as tmp:
        for spec, files in PACKAGES.items():
            dest = f'{OUT}/{spec}'
            if all(os.path.exists(f'{dest}/{f}') for f in files): continue
            members = fetch(npm, spec, tmp)
            licences = [p for p in members if '/' not in p and p.upper().startswith(('LICENSE', 'LICENCE', 'NOTICE', 'COPYING'))]
            for f in files + licences: put(f'{dest}/{f}', members[f])
            print(spec, 'licence' if licences else 'NO LICENCE FILE')
        for (spec, inside), path in FLAT.items():
            if os.path.exists(path): continue
            members = fetch(npm, spec, tmp)
            put(path, members[inside])
            for f in members:
                if f.startswith('LICENSE'): put(f'{os.path.dirname(path)}/{spec.split("/")[1].split("@")[0]}-{f}.txt', members[f])


if __name__ == '__main__':
    main()
