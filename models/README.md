# Vision model (WebRedact -> ONNX)

GhostVision's on-device vision path uses **WebRedact** from the WebPII benchmark
(CC-BY-SA-4.0): a YOLO-style detector that localizes `text` and `image` regions
in web screenshots at ~20 ms CPU (0.753 mAP@50). Source: https://webpii.github.io/
and https://github.com/WebPII/models

WebRedact ships as OpenVINO IR (`nano640.xml` / `nano640.bin`), which browsers
cannot run. We convert it to ONNX so `onnxruntime-web` can run it under WebGPU/WASM.

## Convert

```bash
pip install openvino2onnx openvino
python models/convert_ir_to_onnx.py
```

This downloads the IR from the WebPII repo, converts to `webredact.onnx`, and
copies it to `extension/public/models/webredact.onnx` (picked up by the build).

## Fallback

If conversion fails or the file is absent, the extension still runs: the vision
backend reports `none` and privacy filtering falls back to DOM + regex + OCR.
You can drop any YOLOv8-format ONNX detector (2 classes: text, image) at
`extension/public/models/webredact.onnx` instead.
