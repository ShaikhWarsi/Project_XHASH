from __future__ import annotations

import os
import re

REQUIRED_FRONTEND_ROUTES = [
    ("GET", "/apikey"),
    ("GET", "/traffic/logs"),
    ("GET", "/traffic/bans"),
    ("GET", "/latency/stats"),
    ("GET", "/action-center/pending"),
    ("POST", "/action-center/approve/{order_id}"),
    ("GET", "/health/system"),
    ("GET", "/request-metrics"),
    ("GET", "/scheduler/status"),
    ("GET", "/master-contract/status"),
    ("GET", "/sandbox/config"),
    ("GET", "/analyzer/logs"),
    ("GET", "/global-market/heatmap"),
    ("GET", "/integrations/bots"),
    ("GET", "/hedge-fund/agents"),
    ("POST", "/backtest/run"),
    ("POST", "/workflows/run"),
    ("POST", "/finscript/export"),
    ("POST", "/providers/test"),
    ("GET", "/audit/logs"),
    ("POST", "/llm/stream"),
    ("POST", "/signals/spectre"),
    ("POST", "/rl-training/train"),
    ("GET", "/alphas/{alpha_id}/bench"),
    ("GET", "/cfa/comps"),
]


def test_critical_frontend_routes_exist(app):
    paths = app.openapi()["paths"]
    missing = []
    for method, path in REQUIRED_FRONTEND_ROUTES:
        if path not in paths or method.lower() not in paths[path]:
            missing.append(f"{method} {path}")
    assert not missing, f"Frontend calls missing backend routes: {missing}"


def test_all_frontend_api_calls_match_backend_contract(app):
    paths = set(app.openapi()["paths"])
    compiled_bpaths = []
    for bp in paths:
        clean = bp.rstrip("/") or "/"
        pattern = "^" + re.sub(r"\{[^}]+\}", r"[^/]+", clean) + "$"
        compiled_bpaths.append((re.compile(pattern), clean))

    root = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "frontend", "src")
    pat = re.compile(
        r"(?:api\.(?:get|post|put|patch|delete)|fetchWithTimeout|fetch|axios\.(?:get|post|put|patch|delete))\s*\(\s*([`'\"])(/[^`'\"]+?)\1"
    )

    calls = []
    for dp, _, fs in os.walk(root):
        if "node_modules" in dp:
            continue
        for f in fs:
            if not f.endswith((".ts", ".tsx")):
                continue
            fp = os.path.join(dp, f)
            rel = os.path.relpath(fp, root).replace("\\", "/")
            with open(fp, encoding="utf-8", errors="ignore") as handle:
                txt = handle.read()
            for m in pat.finditer(txt):
                calls.append((m.group(2), rel))

    unmatched = []
    for url, rel in calls:
        clean_url = url.split("?")[0]
        if clean_url.startswith("/api/"):
            clean_url = clean_url[4:]
        clean_url = re.sub(r"\$\{[^}]+\}", "sample_param", clean_url)
        clean_url = clean_url.rstrip("/") or "/"

        if not any(regex.match(clean_url) for regex, _ in compiled_bpaths):
            unmatched.append(f"{url} -> {clean_url} in {rel}")

    assert not unmatched, f"Found {len(unmatched)} unmatched frontend API calls:\n" + "\n".join(sorted(set(unmatched)))
