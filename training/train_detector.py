"""Train the diagram detector on pages from generate_pages.py and export ONNX.

A small single-class, anchor-free detector in the CenterNet style (our own
code, no third-party detector weights or licences): a CNN predicts, on a grid
with 16-pixel cells, a heat map of board centres plus each board's size and
the centre's offset inside its cell.

Model input : "page"  float32 [1, 1, 512, 384], grayscale 0..1, page scaled to
              fit at the top-left and padded with white (see generate_pages.py)
Outputs     : "heat"  [1, 1, 32, 24]  board-centre probability per cell
              "size"  [1, 2, 32, 24]  log(width / 16), log(height / 16) in input pixels
              "offset"[1, 2, 32, 24]  centre position inside the cell, 0..1

    DATA=training/data/pages OUT=training/out EPOCHS=12 python3 training/train_detector.py
"""

import glob
import json
import math
import os
import time

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

H, W, STRIDE = 512, 384, 16
GH, GW = H // STRIDE, W // STRIDE


def conv(cin, cout, stride=1):
    return nn.Sequential(nn.Conv2d(cin, cout, 3, stride, 1, bias=False), nn.BatchNorm2d(cout), nn.ReLU(inplace=True))


class DetNet(nn.Module):
    def __init__(self):
        super().__init__()
        self.s2 = conv(1, 16, 2)  # 256x192
        self.s4 = nn.Sequential(conv(16, 24, 2), conv(24, 24))  # 128x96
        self.s8 = nn.Sequential(conv(24, 48, 2), conv(48, 48))  # 64x48
        self.s16 = nn.Sequential(conv(48, 64, 2), conv(64, 64))  # 32x24
        self.s32 = nn.Sequential(conv(64, 96, 2), conv(96, 96))  # 16x12
        self.s64 = nn.Sequential(conv(96, 128, 2), conv(128, 128))  # 8x6: whole-board context
        self.l32 = nn.Conv2d(96, 64, 1)
        self.l64 = nn.Conv2d(128, 64, 1)
        self.l16 = nn.Conv2d(64, 64, 1)
        self.head = nn.Sequential(conv(64, 64), conv(64, 64))
        self.heat = nn.Conv2d(64, 1, 1)
        self.size = nn.Conv2d(64, 2, 1)
        self.offset = nn.Conv2d(64, 2, 1)
        nn.init.constant_(self.heat.bias, -4.6)  # start near p=0.01

    def forward(self, x):
        f16 = self.s16(self.s8(self.s4(self.s2(x))))
        f32 = self.s32(f16)
        f64 = self.s64(f32)
        p32 = self.l32(f32) + F.interpolate(self.l64(f64), size=f32.shape[-2:], mode="nearest")
        p16 = self.l16(f16) + F.interpolate(p32, size=f16.shape[-2:], mode="nearest")
        h = self.head(p16)
        return self.heat(h), self.size(h), self.offset(h)


def targets(boxes):
    heat = np.zeros((GH, GW), np.float32)
    size = np.zeros((2, GH, GW), np.float32)
    off = np.zeros((2, GH, GW), np.float32)
    mask = np.zeros((GH, GW), np.float32)
    ys, xs = np.mgrid[0:GH, 0:GW]
    for x0, y0, x1, y1 in boxes:
        w, h = max(1.0, x1 - x0), max(1.0, y1 - y0)
        cx, cy = (x0 + x1) / 2 / STRIDE, (y0 + y1) / 2 / STRIDE
        ix, iy = min(GW - 1, int(cx)), min(GH - 1, int(cy))
        sigma = max(0.5, min(w, h) / STRIDE / 6)
        g = np.exp(-((xs - ix) ** 2 + (ys - iy) ** 2) / (2 * sigma**2))
        heat = np.maximum(heat, g)
        heat[iy, ix] = 1.0
        size[:, iy, ix] = (math.log(w / STRIDE), math.log(h / STRIDE))
        off[:, iy, ix] = (cx - ix, cy - iy)
        mask[iy, ix] = 1.0
    return heat, size, off, mask


def load(data):
    imgs, tg = [], []
    for npy in sorted(glob.glob(os.path.join(data, "pages-*.npy"))):
        a = np.load(npy)
        with open(npy[:-4] + ".json") as f:
            boxes = json.load(f)
        imgs.append(a)
        tg += [targets(b) for b in boxes]
    imgs = np.concatenate(imgs)
    heat, size, off, mask = (np.stack([t[k] for t in tg]) for k in range(4))
    return imgs, heat, size, off, mask


def focal(pred_logit, gt):
    p = torch.sigmoid(pred_logit).clamp(1e-4, 1 - 1e-4)
    pos = gt.eq(1).float()
    neg = 1 - pos
    pos_loss = torch.log(p) * (1 - p) ** 2 * pos
    neg_loss = torch.log(1 - p) * p**2 * (1 - gt) ** 4 * neg
    n = pos.sum().clamp(min=1)
    return -(pos_loss.sum() + neg_loss.sum()) / n


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    data = os.environ.get("DATA", os.path.join(here, "data", "pages"))
    out = os.environ.get("OUT", os.path.join(here, "out"))
    epochs = int(os.environ.get("EPOCHS", 12))
    bs = int(os.environ.get("BATCH", 32))
    dev = "cuda" if torch.cuda.is_available() else ("mps" if torch.backends.mps.is_available() else "cpu")
    print("device:", dev)
    imgs, heat, size, off, mask = load(data)
    n = len(imgs)
    nval = max(50, n // 20)
    print(f"pages: {n} ({nval} held out), diagrams: {int(mask.sum())}")
    model = DetNet().to(dev)
    print("parameters:", sum(p.numel() for p in model.parameters()))
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    steps = epochs * ((n - nval) // bs)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=2e-3, total_steps=steps, pct_start=0.1)
    T = lambda a: torch.from_numpy(a).to(dev)  # noqa: E731
    os.makedirs(out, exist_ok=True)
    for ep in range(epochs):
        model.train()
        perm = np.random.permutation(np.arange(nval, n))
        t0, tot, k = time.time(), 0.0, 0
        for i in range(0, len(perm) - bs + 1, bs):
            idx = np.sort(perm[i:i + bs])
            x = T(imgs[idx]).float().unsqueeze(1) / 255
            # Contrast / brightness jitter.
            x = (x - 0.5) * torch.empty(len(idx), 1, 1, 1, device=dev).uniform_(0.7, 1.2) + 0.5 + torch.empty(len(idx), 1, 1, 1, device=dev).uniform_(-0.1, 0.1)
            x = x.clamp(0, 1)
            ph, ps, po = model(x)
            m = T(mask[idx]).unsqueeze(1)
            nm = m.sum().clamp(min=1)
            loss = focal(ph, T(heat[idx]).unsqueeze(1)) + (F.l1_loss(ps * m, T(size[idx]) * m, reduction="sum") + F.l1_loss(torch.sigmoid(po) * m, T(off[idx]) * m, reduction="sum")) / nm
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
            tot += loss.item()
            k += 1
        r = evaluate(model, imgs[:nval], [boxes_from(heat[j], size[j], off[j], mask[j]) for j in range(nval)], dev)
        print(f"epoch {ep + 1}/{epochs}  loss {tot / max(1, k):.4f}  held-out: recall {r['recall']:.3f} precision {r['precision']:.3f} mean IoU {r['iou']:.3f}  ({time.time() - t0:.0f}s)", flush=True)
        torch.save(model.state_dict(), os.path.join(out, "detector.pt"))
    export(model.cpu().eval(), os.path.join(out, "detector.onnx"))


def boxes_from(heat, size, off, mask):
    out = []
    for iy, ix in zip(*np.nonzero(mask)):
        w, h = math.exp(size[0, iy, ix]) * STRIDE, math.exp(size[1, iy, ix]) * STRIDE
        cx, cy = (ix + off[0, iy, ix]) * STRIDE, (iy + off[1, iy, ix]) * STRIDE
        out.append([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2])
    return out


def decode(heat, size, off, thr=0.3):
    """heat: [GH, GW] probabilities; size/off: [2, GH, GW] (offset already 0..1). Same as the app."""
    boxes = []
    for iy in range(GH):
        for ix in range(GW):
            p = heat[iy, ix]
            if p < thr:
                continue
            nb = heat[max(0, iy - 1):iy + 2, max(0, ix - 1):ix + 2]
            if p < nb.max():
                continue
            w, h = math.exp(size[0, iy, ix]) * STRIDE, math.exp(size[1, iy, ix]) * STRIDE
            cx, cy = (ix + off[0, iy, ix]) * STRIDE, (iy + off[1, iy, ix]) * STRIDE
            boxes.append([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, float(p)])
    boxes.sort(key=lambda b: -b[4])
    keep = []
    for b in boxes:
        if all(iou(b, k) < 0.3 for k in keep):
            keep.append(b)
    return keep


def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    i = ix * iy
    return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-9)


@torch.no_grad()
def predict(model, imgs, dev, bs=32):
    model.eval()
    res = []
    for i in range(0, len(imgs), bs):
        x = torch.from_numpy(imgs[i:i + bs]).to(dev).float().unsqueeze(1) / 255
        ph, ps, po = model(x)
        ph, ps, po = torch.sigmoid(ph).cpu().numpy(), ps.cpu().numpy(), torch.sigmoid(po).cpu().numpy()
        res += [decode(ph[j, 0], ps[j], po[j]) for j in range(len(ph))]
    return res


def evaluate(model, imgs, gts, dev):
    preds = predict(model, imgs, dev)
    tp = fp = fn = 0
    ious = []
    for p, gt in zip(preds, gts):
        used = set()
        for b in p:
            best = max(((iou(b, g), k) for k, g in enumerate(gt) if k not in used), default=(0, -1))
            if best[0] >= 0.5:
                tp += 1
                used.add(best[1])
                ious.append(best[0])
            else:
                fp += 1
        fn += len(gt) - len(used)
    return {"recall": tp / max(1, tp + fn), "precision": tp / max(1, tp + fp), "iou": float(np.mean(ious)) if ious else 0.0}


class Exported(nn.Module):
    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, page):
        h, s, o = self.m(page)
        return torch.sigmoid(h), s, torch.sigmoid(o)


def export(model, path):
    x = torch.ones(1, 1, H, W)
    torch.onnx.export(Exported(model), x, path, input_names=["page"], output_names=["heat", "size", "offset"], opset_version=17, dynamo=False)
    print(f"exported {path} ({os.path.getsize(path) / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
