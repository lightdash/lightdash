#!/usr/bin/env python3
"""Compare demo exports offline. Requires Pillow and Poppler (pdfinfo, pdftoppm)."""

import argparse
import base64
import hashlib
import io
import json
import os
import re
import subprocess
import tempfile
from itertools import zip_longest
from pathlib import Path

from PIL import Image, ImageChops


HERE = Path(__file__).resolve().parent
DPI = 96
RGB_DIFFERENCE = 16
INK_THRESHOLD = 215
NAMES = {"reference": "Chromium", "canvas": "Node canvas", "svg": "Server-side SVG"}


def command(*args):
    return subprocess.check_output(args, text=True, env=dict(os.environ, LC_ALL="C"), stderr=subprocess.STDOUT)


def rgb(path):
    with Image.open(path) as image:
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, "white")
        background.paste(rgba, mask=rgba.getchannel("A"))
        return background


def read_source(path):
    meta = {"file": path.name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
    if path.suffix == ".png":
        pages = [rgb(path)]
    else:
        info = command("pdfinfo", "-f", "1", "-l", "999999", path)
        count = int(re.search(r"^Pages:\s+(\d+)$", info, re.MULTILINE).group(1))
        sizes = re.findall(r"^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts", info, re.MULTILINE)
        meta["pageSizesPt"] = [[float(w), float(h)] for w, h in sizes]
        with tempfile.TemporaryDirectory() as tmp:
            prefix = Path(tmp) / "page"
            command("pdftoppm", "-r", str(DPI), "-png", path, prefix)
            rasters = sorted(Path(tmp).glob("page-*.png"), key=lambda p: int(p.stem.split("-")[1]))
            if not (len(rasters) == len(sizes) == count):
                raise ValueError(f"Incomplete PDF page metadata or rasters for {path}")
            pages = [rgb(f) for f in rasters]
    meta.update(pageCount=len(pages), pageSizesPx=[list(im.size) for im in pages])
    return meta, pages


def channel_extreme(image, operation):
    red, green, blue = image.split()
    return operation(operation(red, green), blue)


def region(histogram):
    count = sum(histogram)
    exact = histogram[0]
    changed = sum(histogram[RGB_DIFFERENCE + 1:])
    return {
        "pixels": count, "exactMatches": exact, "changedAbove16": changed,
        "exactMatchPercent": round(100 * exact / count, 5) if count else None,
        "changedAbove16Percent": round(100 * changed / count, 5) if count else None,
    }


def compare(reference, candidate):
    if reference is None or candidate is None:
        return {"comparable": False, "reason": "Missing page"}
    if reference.size != candidate.size:
        return {"comparable": False, "reason": "Raster dimensions differ"}
    difference = channel_extreme(ImageChops.difference(reference, candidate), ImageChops.lighter)
    minimum = ImageChops.darker(channel_extreme(reference, ImageChops.darker),
                               channel_extreme(candidate, ImageChops.darker))
    ink = minimum.point([255 if i < INK_THRESHOLD else 0 for i in range(256)])
    return {"comparable": True, "whole": region(difference.histogram()),
            "inkUnion": region(difference.histogram(mask=ink))}


def embed(image):
    encoded = io.BytesIO()
    image.save(encoded, format="PNG")
    return "data:image/png;base64," + base64.b64encode(encoded.getvalue()).decode("ascii")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("canvas", type=Path, help="directory containing the six canvas demo exports")
    parser.add_argument("out", type=Path, help="output directory for metrics.json and comparison.html")
    parser.add_argument("--svg", type=Path, help="also compare the six SVG engine exports")
    parser.add_argument("--reference", type=Path, default=HERE / "fixtures" / "chromium",
                        help="Chromium export directory (default: bundled fixtures/chromium)")
    args = parser.parse_args()
    directories = {"reference": args.reference, "canvas": args.canvas}
    if args.svg:
        directories["svg"] = args.svg
    results = {
        "dpi": DPI, "pdfRenderer": command("pdftoppm", "-v").splitlines()[0],
        "definitions": {
            "whole": "Every pixel of an equally sized pair of pages.",
            "inkUnion": f"At least one RGB channel is below {INK_THRESHOLD} in either image.",
            "exactMatches": "All three 8-bit RGB channel values match exactly.",
            "changedAbove16": f"The largest absolute RGB channel difference exceeds {RGB_DIFFERENCE}.",
            "raster": f"Images are composited onto white. Both PDFs are rasterized by Poppler at {DPI} dpi. No resizing or alignment. Missing pages or unequal raster sizes have no pixel score.",
        },
        "sources": {}, "comparisons": {},
    }
    images = {}
    for sample in ("bar", "pie", "dashboard"):
        for kind in ("png", "pdf"):
            key = f"{sample}/{kind}"
            results["sources"][key], results["comparisons"][key], images[key] = {}, {}, {}
            for name, folder in directories.items():
                metadata, pages = read_source(folder / f"{sample}.{kind}")
                results["sources"][key][name] = metadata
                images[key][name] = [embed(page) for page in pages]
                if name == "reference":
                    reference = pages
                else:
                    results["comparisons"][key][name] = [compare(a, b) for a, b in zip_longest(reference, pages)]
    payload = {"metrics": results, "images": images, "names": {k: NAMES[k] for k in directories}}
    data = json.dumps(payload, separators=(",", ":")).replace("<", "\\u003c")
    template = (HERE / "viewer-template.html").read_text(encoding="utf-8")
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "metrics.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    (args.out / "comparison.html").write_text(template.replace("{{EXPORT_COMPARISON_DATA}}", data, 1), encoding="utf-8")


if __name__ == "__main__":
    main()
