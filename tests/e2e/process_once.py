"""Opening a book processes every page once in the background; reopening it
restores the diagrams without processing again.

Usage: python3 tests/e2e/process_once.py http://localhost:5173/ book.pdf [expected-count]
"""
import sys
import time

from playwright.sync_api import sync_playwright

url, pdf = sys.argv[1], sys.argv[2]
expected = int(sys.argv[3]) if len(sys.argv) > 3 else None
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = b.new_page(viewport={"width": 1400, "height": 1000})
    page.goto(url)
    t0 = time.time()
    page.set_input_files("input[type=file]", pdf)
    page.wait_for_selector(".progress", timeout=60000)
    print("progress:", page.locator(".progress span").inner_text())
    page.wait_for_selector("text=/Book processed/", timeout=1800000)
    print(f"processed in {time.time() - t0:.0f}s:", page.locator(".hint").inner_text())
    count = page.locator(".hitbox").count()  # only pages near the screen render hit-boxes
    stored = page.evaluate("""async () => {
      const db = await new Promise((res) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => res(r.result) })
      return await new Promise((res) => { const q = db.transaction('diagrams').objectStore('diagrams').count(); q.onsuccess = () => res(q.result) })
    }""")
    print("diagrams stored:", stored)
    page.reload()
    page.wait_for_selector(".page canvas", timeout=60000)
    page.wait_for_timeout(2000)
    again = page.locator(".progress").count()
    print("progress bar after reopening:", "shown (BAD)" if again else "none (process-once works)")
    b.close()
ok = (expected is None or stored == expected) and not again
sys.exit(0 if ok else 1)
