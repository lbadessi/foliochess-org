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
nb = {"cells": cells, "metadata": {"accelerator": "GPU", "kernelspec": {"name": "python3", "display_name": "Python 3"}, "language_info": {"name": "python"}}, "nbformat": 4, "nbformat_minor": 5}
json.dump(nb, open(os.path.join(ROOT, "training", "train_colab.ipynb"), "w"), indent=1)
print("wrote training/train_colab.ipynb")
