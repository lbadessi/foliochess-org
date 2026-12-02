"""Checks the interim page scan: 'Find diagrams' on each test page should add
one hit-box per known diagram, at the right place.

Usage: python3 tests/e2e/auto_scan.py http://localhost:5173/ tests/fixtures/test-book.pdf
"""
import json
import sys

from playwright.sync_api import sync_playwright

url, pdf = sys.argv[1], sys.argv[2]
truth = json.load(open(pdf.replace(".pdf", ".json")))
bad = 0
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = b.new_page(viewport={"width": 1400, "height": 1000})
    page.goto(url)
    page.set_input_files("input[type=file]", pdf)
    page.wait_for_selector(".page canvas", timeout=20000)
    for n in sorted({t["page"] for t in truth}):
        page.evaluate("n => document.querySelector(`.page[data-page=\"${n}\"]`).scrollIntoView()", n)
        page.wait_for_function("n => document.querySelector('.topbar-tools .small').textContent.startsWith(n + ' /')", arg=n, timeout=10000)
        page.get_by_role("button", name="⌕ Find diagrams").click()
        page.wait_for_selector("text=/Found|No new diagrams/", timeout=60000)
        print(f"page {n}:", page.locator(".hint").inner_text())
        stored = page.evaluate("""async () => {
          const db = await new Promise((res) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => res(r.result) })
          return await new Promise((res) => { const q = db.transaction('diagrams').objectStore('diagrams').getAll(); q.onsuccess = () => res(q.result) })
        }""")
        for t in [t for t in truth if t["page"] == n]:
            r = t["rect"]
            hit = [d for d in stored if d["page"] == n and abs(d["rect"]["x"] + d["rect"]["w"] / 2 - r["x"] - r["w"] / 2) < 0.05
                   and abs(d["rect"]["y"] + d["rect"]["h"] / 2 - r["y"] - r["h"] / 2) < 0.05]
            ok = bool(hit)
            bad += not ok
            print(f"  diagram at y={r['y']:.2f}: {'found' if ok else 'MISSED'}" + (f", read {hit[0]['placement']} ({'exact' if hit[0]['placement'] == t['placement'] else 'differs'})" if hit else ""))
    b.close()
sys.exit(1 if bad else 0)
