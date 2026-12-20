"""Runs every tests/test_*.py against a local copy of the site.
Usage (from the repo root):  python tests/run_all.py [name-filter]
Starts `python -m http.server 8766` from the repo root if nothing is listening there."""
import os, sys, glob, socket, subprocess, time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PORT = 8766
SLOW = {'test_scanner_set'}


def listening(port):
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(('127.0.0.1', port)) == 0


server = None
if not os.environ.get('UPMYPDF_BASE') and not listening(PORT):
    server = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        if listening(PORT): break
        time.sleep(0.1)

filt = sys.argv[1] if len(sys.argv) > 1 else ''
results = []
try:
    for path in sorted(glob.glob(os.path.join(HERE, 'test_*.py'))):
        name = os.path.basename(path)[:-3]
        if filt and filt not in name:
            continue
        # over 10 minutes: run locally before a scanner release, not on every push
        if os.environ.get('CI') and name in SLOW and not filt:
            print(f'skip {name} (slow; run locally)'); continue
        t0 = time.time()
        p = subprocess.run([sys.executable, '-X', 'utf8', path], cwd=HERE, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=1200)
        ok = p.returncode == 0
        results.append((name, ok, time.time() - t0))
        print(p.stdout[-4000:])
        if not ok:
            print(p.stderr[-3000:])
finally:
    if server:
        server.terminate()

print('\n==== summary')
for name, ok, secs in results:
    print(f"{'PASS' if ok else 'FAIL'}  {name}  ({secs:.0f}s)")
sys.exit(0 if results and all(ok for _, ok, _ in results) else 1)
