"""Check the detector on real pages: rendered page images plus reference boxes.

    python3 training/eval_detector_pages.py detector.pt pages_meta.json reference.json
pages_meta.json: [[raw float32 gray file, width, height], ...]; reference.json maps
each raw file to the classic finder's rects (normalized, with its 20% margin).
"""
import json
import sys

import numpy as np
import torch
from PIL import Image

import train_detector as td

model = td.DetNet()
model.load_state_dict(torch.load(sys.argv[1], map_location="cpu"))
meta = json.load(open(sys.argv[2]))
ref = json.load(open(sys.argv[3]))
imgs, gts, names = [], [], []
for f, w, h in meta:
    a = np.fromfile(f, dtype=np.float32).reshape(h, w)
    s = min(td.W / w, td.H / h)
    small = Image.fromarray(a.clip(0, 255).astype(np.uint8)).resize((round(w * s), round(h * s)), Image.BILINEAR)
    page = Image.new("L", (td.W, td.H), 255)
    page.paste(small, (0, 0))
    imgs.append(np.asarray(page))
    boxes = []
    for r in ref[f]:
        cx, cy = (r["x"] + r["w"] / 2) * w * s, (r["y"] + r["h"] / 2) * h * s
        bw, bh = r["w"] * w * s / 1.4, r["h"] * h * s / 1.4
        boxes.append([cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2])
    gts.append(boxes)
    names.append(f.split("/")[-1])
imgs = np.stack(imgs)
preds = td.predict(model, imgs, "cpu")
tp = fp = fn = 0
for n, p, g in zip(names, preds, gts):
    hit = [any(td.iou(b, x) >= 0.5 for b in p) for x in g]
    extra = [b for b in p if not any(td.iou(b, x) >= 0.5 for x in g)]
    tp += sum(hit); fn += len(g) - sum(hit); fp += len(extra)
    if not all(hit) or extra:
        print(n, "missed", len(g) - sum(hit), "extra", [round(b[4], 2) for b in extra], "best ious", [round(max([td.iou(b, x) for b in p] or [0]), 2) for x in g])
print(f"real pages: found {tp}/{tp + fn}, extra {fp}")
