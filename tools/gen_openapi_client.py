"""توليد هيكل عميل TypeScript minimal من /openapi.json (بند 49).

Usage:
  python tools/gen_openapi_client.py --url http://127.0.0.1:8113 --out frontend/api-client.ts
"""
from __future__ import annotations

import argparse
import json
import urllib.request


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:8113")
    ap.add_argument("--out", default="frontend/api-client.ts")
    args = ap.parse_args()

    with urllib.request.urlopen(f"{args.url}/openapi.json", timeout=30) as r:
        schema = json.load(r)

    lines = [
        "// Auto-generated from OpenAPI. Regenerate with tools/gen_openapi_client.py",
        "export const API_BASE = process.env.API_BASE || \"\";",
        "",
        "async function request(path: string, init?: RequestInit) {",
        "  const res = await fetch(API_BASE + path, init);",
        "  if (!res.ok) throw new Error(`HTTP ${res.status}`);",
        "  return res.json();",
        "}",
        "",
    ]
    for path, methods in (schema.get("paths") or {}).items():
        for method, meta in (methods or {}).items():
            if method.lower() not in ("get", "post", "put", "delete", "patch"):
                continue
            fn = (meta.get("operationId") or f"{method}_{path}").replace("-", "_")
            lines.append(f"export async function {fn}(body?: unknown) {{")
            lines.append(f"  return request({path!r}, {{ method: \"{method.upper()}\", ")
            lines.append("    headers: { \"Content-Type\": \"application/json\" },")
            lines.append("    body: body ? JSON.stringify(body) : undefined,")
            lines.append("  });")
            lines.append("}")
            lines.append("")

    with open(args.out, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))
    print(f"wrote {args.out} ({len(lines)} lines)")


if __name__ == "__main__":
    main()