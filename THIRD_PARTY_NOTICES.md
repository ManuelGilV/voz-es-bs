# Third-party notices

## SMaLL-100 and the ONNX export

The app downloads the int8 ONNX weights and tokenizer from
[casawolice/small100-onnx](https://huggingface.co/casawolice/small100-onnx),
based on [alirezamsh/small100](https://huggingface.co/alirezamsh/small100).
The SMaLL-100 model and the ONNX export are distributed under the MIT License.

The TypeScript tokenizer in `src/translation/small100Tokenizer.ts` is an
adaptation of the tokenizer example published in
[casawolice/small100-onnx at commit 0f6cfdd](https://huggingface.co/casawolice/small100-onnx/commit/0f6cfddc901273d71510f792f24bdfe5af2d2e6d).

The app also uses [`@noble/hashes` 2.5.1](https://github.com/paulmillr/noble-hashes)
to verify the downloaded model files in bounded memory. It is distributed under
the MIT License.

### MIT License

Copyright (c) 2022 Alireza Mohammadshahi
Copyright (c) 2022 Paul Miller (https://paulmillr.com)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the “Software”), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
