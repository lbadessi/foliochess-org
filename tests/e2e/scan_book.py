"""Run 'Find diagrams' on a range of pages of a real book and dump what the app
stored (page, box, FEN, confidence) as JSON, for review with review_sheet.py.

Usage: python3 tests/e2e/scan_book.py http://localhost:5173/ book.pdf 7 31 out.json [model-url]
"""
import json
import sys

from playwright.sync_api import sync_playwright

url, pdf, first, last, out = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
if len(sys.argv) > 6:
    url += "?model=" + sys.argv[6]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = b.new_page(viewport={"width": 1400, "height": 1000})
    page.goto(url)
    page.set_input_files("input[type=file]", pdf)
    page.wait_for_selector(".page canvas", timeout=60000)
    for n in range(first, last + 1):
        page.evaluate("n => document.querySelector(`.page[data-page=\"${n}\"]`).scrollIntoView()", n)
        page.wait_for_function("n => document.querySelector('.topbar-tools .small').textContent.startsWith(n + ' /')", arg=n, timeout=15000)
        page.get_by_role("button", name="⌕ Find diagrams").click()
        page.wait_for_function("n => /Found|No new diagrams|failed/.test(document.querySelector('.hint')?.textContent || '') && !document.querySelector('.topbar-tools button[disabled]')", arg=n, timeout=120000)
        print(f"page {n}: {page.locator('.hint').inner_text()}", flush=True)
        page.locator(".hint").click()  # dismiss
    stored = page.evaluate("""async () => {
      const db = await new Promise((res) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => res(r.result) })
      return await new Promise((res) => { const q = db.transaction('diagrams').objectStore('diagrams').getAll(); q.onsuccess = () => res(q.result) })
    }""")
    b.close()
json.dump(sorted(stored, key=lambda d: (d["page"], d["rect"]["y"], d["rect"]["x"])), open(out, "w"), indent=1)
print(f"{len(stored)} diagrams -> {out}")
