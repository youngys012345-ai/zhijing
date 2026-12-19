# Third-party notices

## openJiuwen and WorkSwarm

- The optional Zhijing sidecar depends on [openJiuwen agent-core](https://github.com/openJiuwen-ai/agent-core) `0.1.22`, licensed under the Apache License 2.0.
- The reusable Skill is packaged and import-tested against [WorkSwarm / JiuwenSwarm](https://github.com/openJiuwen-ai/jiuwenswarm) `0.2.10`, licensed under the Apache License 2.0.

These upstream projects and their trademarks are not relicensed under Zhijing's MIT License. Installed Python distributions retain their own license files and notices.

## Noto Sans SC glyph outlines

The custom `知径` wordmark starts from the two glyph outlines in Noto Sans SC
Bold and adds original gradients, spacing, and route details. Noto Sans SC is
copyright 2014-2020 Adobe and is licensed under the SIL Open Font License 1.1.

## Archify

The knowledge-graph finder and directed reachability interactions are adapted
from ideas and small runtime patterns in [Archify](https://github.com/tt-a1i/archify).

Archify is licensed under the MIT License:

Copyright (c) 2026 tt-a1i (Archify)  
Copyright (c) 2025 Cocoon AI

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Uiverse gooey button reference

The primary-button hover treatment is an original theme adaptation inspired
by the `cssbuttons-io` Uiverse example supplied by the user. It does not copy
the example's CSS.

## Document parsing and OCR

- [unpdf](https://github.com/unjs/unpdf), MIT License, is used for PDF text extraction and browser page rendering.
- [Mammoth.js](https://github.com/mwilliamson/mammoth.js), BSD-2-Clause License, is used for DOCX text extraction.
- [Tesseract.js](https://github.com/naptha/tesseract.js), Apache-2.0 License, is loaded on demand for local lightweight OCR of scanned PDFs.

The OCR Worker and LSTM WebAssembly files are copied from the installed
Tesseract packages during prebuild/predev. Browsers load them on demand from
this site's `/ocr/runtime/` path. The simplified Chinese language data is
bundled at `/ocr/languages/chi_sim.traineddata.gz`, from
`@tesseract.js-data/chi_sim@1.0.0/4.0.0_best_int` (Apache-2.0,
https://github.com/naptha/tessdata). Its SHA-256 is
`b8a23f10c7de500891eb458a8adc9cc58ab7f242f08b7d149f5e9aea4ad5db7c`.
OCR output is marked as approximate and must not be presented as a verified
transcription. No runtime CDN request is required.
