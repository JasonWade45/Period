"""اختبار حمل بسيط لـ /v1/chat (بند 43). uses urllib only (no external deps).

Usage:
  python tools/load_test.py --url http://127.0.0.1:8113 --users 10 --requests 50 --api-key KEY
"""
from __future__ import annotations

import argparse
import json
import threading
import time
import urllib.request
import urllib.error


def worker(url, api_key, n, results, idx):
    latencies = []
    errors = 0
    for _ in range(n):
        payload = json.dumps({"message": "test", "language_hint": "ar"}).encode()
        req = urllib.request.Request(f"{url}/v1/chat", data=payload, method="POST")
        req.add_header("Content-Type", "application/json")
        if api_key:
            req.add_header("X-API-Key", api_key)
        t0 = time.perf_counter()
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                r.read()
        except Exception:  # noqa: BLE001
            errors += 1
        latencies.append((time.perf_counter() - t0) * 1000)
    results[idx] = (latencies, errors)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:8113")
    ap.add_argument("--users", type=int, default=5)
    ap.add_argument("--requests", type=int, default=20)
    ap.add_argument("--api-key", default="")
    args = ap.parse_args()

    per_user = max(1, args.requests // args.users)
    results = [None] * args.users
    threads = [threading.Thread(target=worker, args=(args.url, args.api_key, per_user, results, i))
               for i in range(args.users)]
    t0 = time.perf_counter()
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    total_time = time.perf_counter() - t0

    all_lat = []
    total_errors = 0
    for lat, err in results:
        all_lat.extend(lat)
        total_errors += err
    all_lat.sort()
    n = len(all_lat)
    print(f"users={args.users} req/user={per_user} total={n} errors={total_errors}")
    print(f"total_time={total_time:.2f}s rps={n/total_time:.1f}")
    if n:
        print(f"p50={all_lat[n//2]:.0f}ms p95={all_lat[int(n*0.95)]:.0f}ms p99={all_lat[int(n*0.99)]:.0f}ms")


if __name__ == "__main__":
    main()