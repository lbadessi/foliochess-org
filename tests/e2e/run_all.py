# Runs every end-to-end check that needs only the files in this repository (no private books), one after another.
#   npm run dev                                   (in another terminal)
#   py tests/e2e/run_all.py [http://localhost:5173/]
# Run from the repository root. Exits non-zero if any script fails. The scripts that need real books (Woodpecker,
# Chess Fundamentals, Tal...) take the book's path as an argument and are run by hand; see CONTRIBUTING.md.
import os, subprocess, sys, time

URL = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173/').rstrip('/') + '/'
HERE = os.path.dirname(os.path.abspath(__file__))
SUITE = [
    ['auto_scan.py', URL, 'tests/fixtures/test-book.pdf'],
    ['manual_select.py', URL, 'tests/fixtures/test-book.pdf'],
    ['steady_read.py', URL],
    ['epub_scan.py', URL],
    ['epub_sanitize.py', URL],
    ['moves_regression.py', URL],
    ['engine_switch.py', URL],
    ['auto_flip.py', URL],
    ['promotion.py', URL],
    ['lichess_export.py', URL],
]

failed = []
for script, *args in SUITE:
    start = time.time()
    r = subprocess.run([sys.executable, os.path.join(HERE, script), *args], capture_output=True, text=True, encoding='utf-8', errors='replace')
    ok = r.returncode == 0
    print(f"{'ok  ' if ok else 'FAIL'} {script} ({time.time() - start:.0f}s)", flush=True)
    if not ok:
        failed.append(script)
        print((r.stdout + r.stderr)[-3000:])
print(f'\n{len(failed)} of {len(SUITE)} failed: {", ".join(failed)}' if failed else f'\nall {len(SUITE)} passed')
sys.exit(1 if failed else 0)
