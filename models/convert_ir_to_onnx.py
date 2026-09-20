"""download WebRedact (OpenVINO IR) and convert it to ONNX for in-browser use.

usage:
    pip install openvino2onnx openvino onnx
    python models/convert_ir_to_onnx.py

note: onnx>=1.20 removed onnx.mapping which openvino2onnx still imports.
this script installs a tiny compatibility shim before conversion.
"""

from __future__ import annotations

import shutil
import sys
import types
import urllib.request
from pathlib import Path

RAW = "https://raw.githubusercontent.com/WebPII/models/main/webredact"
FILES = ["nano640.xml", "nano640.bin"]
HERE = Path(__file__).resolve().parent
OUT = HERE / "webredact.onnx"
EXT_DIR = HERE.parent / "extension" / "public" / "models"


def install_onnx_mapping_shim() -> None:
    """re-create onnx.mapping for openvino2onnx on onnx>=1.20."""
    if "onnx.mapping" in sys.modules:
        return
    try:
        import onnx.mapping  # noqa: F401

        return
    except ModuleNotFoundError:
        pass

    from onnx import _mapping

    shim = types.ModuleType("onnx.mapping")
    shim.TENSOR_TYPE_MAP = _mapping.TENSOR_TYPE_MAP
    shim.TENSOR_TYPE_TO_NP_TYPE = {
        k: v.np_dtype for k, v in _mapping.TENSOR_TYPE_MAP.items()
    }
    shim.NP_TYPE_TO_TENSOR_TYPE = {
        v.np_dtype: k for k, v in _mapping.TENSOR_TYPE_MAP.items()
    }
    sys.modules["onnx.mapping"] = shim
    print("[shim] installed onnx.mapping compatibility layer for onnx>=1.20")


def download() -> None:
    """fetch the IR files next to this script."""
    for name in FILES:
        dst = HERE / name
        if dst.exists():
            print(f"[skip] {name} already present")
            continue
        url = f"{RAW}/{name}"
        print(f"[get] {url}")
        urllib.request.urlretrieve(url, dst)


def convert() -> None:
    """convert OpenVINO IR to ONNX via openvino2onnx (with shim)."""
    # shim MUST be installed before importing openvino2onnx
    install_onnx_mapping_shim()
    from openvino2onnx import convert as ov_convert

    xml = HERE / "nano640.xml"
    print(f"[convert] {xml} -> {OUT}")
    # passing the .xml path makes openvino2onnx detect the IR domain and
    # load the matching .bin automatically from the same folder.
    # openvino2onnx only downgrades to opset 13+; ort-web handles 13 fine
    model = ov_convert(str(xml), target_opset=13, print_passes=False)
    OUT.write_bytes(model.SerializeToString())
    print(f"[convert] wrote {OUT} ({OUT.stat().st_size:,} bytes)")


def install() -> None:
    """copy the onnx into the extension public folder."""
    if not OUT.exists():
        raise FileNotFoundError(f"missing {OUT}; conversion did not produce an onnx file")
    EXT_DIR.mkdir(parents=True, exist_ok=True)
    dest = EXT_DIR / "webredact.onnx"
    shutil.copy2(OUT, dest)
    print(f"[done] copied to {dest}")


if __name__ == "__main__":
    download()
    convert()
    install()
