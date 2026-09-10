"""download WebRedact (OpenVINO IR) and convert it to ONNX for in-browser use.

usage:
    pip install openvino2onnx openvino
    python models/convert_ir_to_onnx.py
"""

import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

RAW = "https://raw.githubusercontent.com/WebPII/models/main"
FILES = ["nano640.xml", "nano640.bin"]
HERE = Path(__file__).resolve().parent
OUT = HERE / "webredact.onnx"
EXT_DIR = HERE.parent / "extension" / "public" / "models"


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
    """run openvino2onnx to produce webredact.onnx."""
    xml = HERE / "nano640.xml"
    print(f"[convert] {xml} -> {OUT}")
    subprocess.check_call(
        [sys.executable, "-m", "openvino2onnx", str(xml), str(OUT), "-v", "12"]
    )


def install() -> None:
    """copy the onnx into the extension public folder."""
    EXT_DIR.mkdir(parents=True, exist_ok=True)
    shutil.copy2(OUT, EXT_DIR / "webredact.onnx")
    print(f"[done] copied to {EXT_DIR / 'webredact.onnx'}")


if __name__ == "__main__":
    download()
    convert()
    install()
