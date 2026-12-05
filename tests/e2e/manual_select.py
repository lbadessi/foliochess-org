"""End-to-end check: open the test book, drag a box around each known diagram,
and compare what the app stored with the truth file. Also checks Stockfish runs.

Usage: python3 tests/e2e/manual_select.py http://localhost:5173/ tests/fixtures/test-book.pdf [model-url]
"""
import json
import sys

from playwright.sync_api import sync_playwright

url, pdf = sys.argv[1], sys.argv[2]
if len(sys.argv) > 3:
    url += "?model=" + sys.argv[3]
truth = json.load(open(pdf.replace(".pdf", ".json")))
failures = 0

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 1400, "height": 1000})
    logs = []
    page.on("console", lambda m: logs.append(f"{m.type}: {m.text}"))
    page.on("pageerror", lambda e: logs.append(f"pageerror: {e}"))
    page.goto(url)
    # Start with the analysis window closed so page geometry is stable while boxes are drawn.
    page.evaluate("localStorage.setItem('reader.panel', 'off'); localStorage.setItem('analysis.engine.v2', 'on')")
    page.set_input_files("input[type=file]", pdf)
    page.wait_for_selector(".page canvas", timeout=20000)
    # Let the automatic first pass finish; boxes drawn below replace its finds.
    page.wait_for_selector("text=/Book processed/", timeout=300000)
    page.locator(".hint").click()

    for i, t in enumerate(truth):
        el = page.locator(f'.page[data-page="{t["page"]}"]')
        page.get_by_role("button", name="⬚ Select diagram").click()
        page.wait_for_timeout(200)
        # Scroll so the diagram sits near the top of the reading area.
        page.evaluate("""([n, y]) => { const c = document.querySelector('.pages'); const e = document.querySelector(`.page[data-page="${n}"]`);
            c.scrollTop += e.getBoundingClientRect().top - c.getBoundingClientRect().top + y * e.offsetHeight - 40 }""", [t["page"], t["rect"]["y"]])
        el.locator("canvas").wait_for(timeout=10000)
        page.wait_for_timeout(600)
        box = el.bounding_box()
        r = t["rect"]
        x0, y0 = box["x"] + r["x"] * box["width"], box["y"] + r["y"] * box["height"]
        x1, y1 = x0 + r["w"] * box["width"], y0 + r["h"] * box["height"]
        page.mouse.move(x0, y0); page.mouse.down()
        page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=5)
        page.mouse.move(x1, y1, steps=5); page.mouse.up()
        page.wait_for_selector(".panel .analysis", timeout=30000)
        page.wait_for_timeout(300)
        stored = page.evaluate("""async () => {
          const db = await new Promise((res, rej) => { const r = indexedDB.open('chess-ebook-reader'); r.onsuccess = () => res(r.result); r.onerror = rej })
          return await new Promise((res) => { const q = db.transaction('diagrams').objectStore('diagrams').getAll(); q.onsuccess = () => res(q.result) })
        }""")
        d = sorted(stored, key=lambda x: x["createdAt"])[-1]
        ok = d["placement"] == t["placement"] and d["sideToMove"] == t["side"] and d["orientation"] == t["orientation"]
        failures += not ok
        print(f"diagram {i+1} p{t['page']}: {'OK ' if ok else 'BAD'} placement={d['placement']} side={d['sideToMove']}({d['sideSource']}) "
              f"orient={d['orientation']} minConf={d['minConfidence']:.2f}")
        if not ok:
            print(f"   expected {t['placement']} side={t['side']} orient={t['orientation']}")
        page.screenshot(path=f"/tmp/e2e-{i+1}.png")
        page.get_by_role("button", name="Close").click()

    # Double-tap the first hit-box and wait for engine output.
    first = page.locator('.page[data-page="1"] .hitbox').nth(1)  # diagram 2 reads correctly
    first.scroll_into_view_if_needed()
    first.dblclick()
    page.wait_for_selector(".line .score", timeout=30000)
    page.wait_for_timeout(2500)
    print("engine:", page.locator(".engine-name").first.inner_text().replace(chr(10), " "), "|", page.locator(".line").first.inner_text())
    page.screenshot(path="/tmp/e2e-engine.png")

    # Reload: diagrams must come back from IndexedDB without re-processing.
    page.reload()
    page.wait_for_selector(".hitbox", timeout=20000)
    print("hitboxes after reload:", page.locator(".hitbox").count())
    errs = [l for l in logs if l.startswith(("error", "pageerror"))]
    print("console errors:", errs[:5] or "none")
    browser.close()

sys.exit(1 if failures else 0)
