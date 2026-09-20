# Vision model (WebRedact → ONNX)

GhostVision's on-device vision path uses **WebRedact** from the WebPII benchmark
(CC-BY-SA-4.0): a YOLO-style detector for `text` / `image` regions in screenshots.

Source: https://github.com/WebPII/models (files under `webredact/`)

## Convert

```bash
pip install openvino2onnx openvino onnx
python models/convert_ir_to_onnx.py
npm run build:extension
```

This downloads `nano640.xml` + `nano640.bin`, converts to `webredact.onnx`
(~12 MB), and copies it into `extension/public/models/`.

**Note:** `onnx>=1.20` removed `onnx.mapping`, which breaks stock `openvino2onnx`.
The convert script installs a compatibility shim automatically — you do not need
to downgrade onnx.

## Fallback

If the ONNX file is absent, the extension still runs: vision backend reports
`none` and privacy filtering uses DOM + regex + OCR.
