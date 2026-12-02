"""Rebuilds training/train_colab.ipynb with the current training scripts inlined.

    python3 training/build_notebook.py
"""
import json
import os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
read = lambda p: open(os.path.join(ROOT, p)).read()
def code(src): return {"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [], "source": src.splitlines(keepends=True)}
def md(src): return {"cell_type": "markdown", "metadata": {}, "source": src.splitlines(keepends=True)}
cells = [
md("""# Train the chess diagram square classifier (free GPU)

Works on **Kaggle** (verify your phone in Settings, then Session options → Accelerator → GPU T4, Internet on) or **Google Colab** (Runtime → Change runtime type → T4 GPU).

1. Pick the GPU as above. The training cell must print `device: cuda`; if it says `cpu`, stop: no GPU was given.
2. Run all cells. No token or login needed: the training code is inside this notebook.
3. Check the line `piece sources: {...}`: it should list `font`, `svg` and `unicode` sources.
4. About 30 minutes later the last cell downloads `tilenet.onnx` (on Kaggle: click the link it prints). Send that file back in the project thread.
"""),
code("!pip -q install cairosvg onnx onnxscript\n!mkdir -p training"),
code("%%writefile training/fetch_assets.py\n" + read("training/fetch_assets.py")),
code("%%writefile training/generate.py\n" + read("training/generate.py")),
code("%%writefile training/train.py\n" + read("training/train.py")),
code("""# Piece sets (lichess) and diagram fonts (CTAN), then a preview of generated diagrams.
!python training/fetch_assets.py
!python training/generate.py --boards 16 --preview training/out/preview.png
from IPython.display import Image
Image('training/out/preview.png')"""),
code("""# 40,000 book-style diagrams (2.5M squares). About 10 minutes.
!python training/generate.py --boards 40000 --shard 1000"""),
code("""# Train on the GPU. Check that the first line says "device: cuda".
!EPOCHS=10 CORPUS=training/data/book OUT=training/out python training/train.py"""),
code("""# Download the model
try:
    from google.colab import files
    files.download('training/out/tilenet.onnx')
except ImportError:  # Kaggle and others: click the link below
    from IPython.display import FileLink, display
    display(FileLink('training/out/tilenet.onnx'))"""),
]
def save(cells, name):
    nb = {"cells": cells, "metadata": {"accelerator": "GPU", "kernelspec": {"name": "python3", "display_name": "Python 3"}, "language_info": {"name": "python"}}, "nbformat": 4, "nbformat_minor": 5}
    json.dump(nb, open(os.path.join(ROOT, "training", name), "w"), indent=1)
    print(f"wrote training/{name}")


save(cells, "train_colab.ipynb")

detector_cells = [
md("""# Train the chess diagram detector (free GPU)

Same setup as the square classifier notebook: on **Kaggle** pick Accelerator → GPU T4 with Internet on, or on **Colab** Runtime → T4 GPU.

1. Run all cells. The training cell must print `device: cuda`.
2. Each epoch prints `held-out: recall ... precision ...` on generated pages; both should end above 0.98.
3. About 40 minutes later the last cell downloads `detector.onnx` (on Kaggle: click the link). Send it back in the project thread.
"""),
code("!pip -q install cairosvg onnx onnxscript\n!mkdir -p training"),
code("%%writefile training/fetch_assets.py\n" + read("training/fetch_assets.py")),
code("%%writefile training/generate.py\n" + read("training/generate.py")),
code("%%writefile training/generate_pages.py\n" + read("training/generate_pages.py")),
code("%%writefile training/train_detector.py\n" + read("training/train_detector.py")),
code("""# Piece sets and diagram fonts, then a preview of generated pages (red boxes = labels).
!python training/fetch_assets.py
!cd training && python generate_pages.py --pages 8 --preview out/pages.png
from IPython.display import Image
Image('training/out/pages.png')"""),
code("""# 30,000 book pages with diagrams. About 15 minutes.
!cd training && python generate_pages.py --pages 30000 --out data/pages"""),
code("""# Train on the GPU. Check that the first line says "device: cuda".
!cd training && EPOCHS=20 BATCH=64 DATA=data/pages OUT=out python train_detector.py"""),
code("""# Download the model
try:
    from google.colab import files
    files.download('training/out/detector.onnx')
except ImportError:  # Kaggle and others: click the link below
    from IPython.display import FileLink, display
    display(FileLink('training/out/detector.onnx'))"""),
]
save(detector_cells, "train_detector_colab.ipynb")

