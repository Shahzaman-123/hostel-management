#!/usr/bin/env python3
"""Deploy the locally built Hostel Management System SPA (dist/) to Cloudflare Workers
as a static-assets site: https://hostel-management.<subdomain>.workers.dev

Usage: deploy-cloudflare.py [<account-id>]

Flow (wrangler-equivalent, via the API directly):
  1. Walk dist/ -> manifest of web paths with SHA-256 hashes + sizes.
  2. Create an assets-upload session:
       POST /accounts/{id}/workers/scripts/hostel-management/assets-upload-session
  3. Upload the files in buckets:
       POST /accounts/{id}/workers/assets/upload?jwt={jwt}
     (each part is named by the file's hash; the response returns a fresh
     JWT to use for the next bucket / the final script upload)
  4. Upload the Worker script (a tiny shim serving env.ASSETS) with the
     assets JWT + config in metadata:
       PUT /accounts/{id}/workers/scripts/hostel-management (multipart)
  5. Enable the workers.dev subdomain and print the live URL.

The Cloudflare API token is never read here: it lives in the registered
connection custom.cloudflare and is applied as a surrogate by
dynamic_credentials.py (Sentinel swaps in the real token on approved
requests to api.cloudflare.com).

NOTE: the PATCH subdomain endpoint rejects API-token auth (405 code
10405) — workers.dev must be toggled in the dashboard the first time;
afterwards this is a no-op (same as photo-studio deploy.py step 4).
"""

import base64
import hashlib
import json
import mimetypes
import os
import sys
import urllib.error
import urllib.request
import uuid

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request

BASE = "https://api.cloudflare.com/client/v4"
CREDENTIAL = "custom.cloudflare"
ALLOWED_HOSTS = ["api.cloudflare.com"]
WORKER_NAME = "hostel-management"
DEFAULT_ACCOUNT_ID = "12ae21448ca6af47640466690019f79f"  # Shahzamaniqbal701@gmail.com's Account
HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, "dist")

# Tiny shim: serve everything from the Static Assets binding.
SHIM_WORKER_JS = b"""export default {
  async fetch(request, env) {
    return env.ASSETS.fetch(request);
  },
};
"""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused, verify the endpoint")


def api(method, path, body=None, headers=None, raw=False, auth=True):
    data = None
    hdrs = dict(headers or {})
    if body is not None:
        if raw:
            data = body if isinstance(body, bytes) else body.encode("utf-8")
        else:
            data = json.dumps(body).encode("utf-8")
            hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(BASE + path, data=data, method=method)
    for k, v in hdrs.items():
        req.add_header(k, v)
    # The assets-upload endpoint is authenticated by the session JWT in the
    # query string (wrangler sends no API token there); sending the token
    # as well gets a 401.
    if auth:
        add_surrogate_to_request(req, CREDENTIAL, allowed_hosts=ALLOWED_HOSTS)
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=120) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        try:
            payload = json.loads(exc.read().decode("utf-8"))
        except Exception:
            raise RuntimeError(f"{method} {path} -> HTTP {exc.code}: {exc.reason}")
        raise RuntimeError(f"{method} {path} -> {json.dumps(payload)}")
    if not payload.get("success", True):
        raise RuntimeError(f"{method} {path} -> {json.dumps(payload)}")
    return payload.get("result")


def collect_assets():
    """Walk dist/ -> {web_path: (disk_path, sha256_hex, size)}."""
    assets = {}
    for root, _dirs, files in os.walk(DIST):
        for fname in files:
            disk = os.path.join(root, fname)
            rel = os.path.relpath(disk, DIST).replace(os.sep, "/")
            web = "/" + rel
            with open(disk, "rb") as fh:
                data = fh.read()
            # API rejects 64-char hex ("size too large") and both base64
            # variants ("invalid hash string") — the validator wants short
            # hex only. Use the first 32 hex chars of the SHA-256 digest.
            digest = hashlib.sha256(data).hexdigest()[:32]
            assets[web] = (disk, digest, len(data))
    if not assets:
        raise RuntimeError(f"no files found under {DIST} — build the app first")
    return assets


def main(argv):
    account_id = argv[1] if len(argv) > 1 else DEFAULT_ACCOUNT_ID

    # 1. Manifest.
    print("[1/5] Collecting assets from dist/ ...")
    assets = collect_assets()
    total = sum(size for _d, _h, size in assets.values())
    print(f"      {len(assets)} files, {total} bytes")
    manifest = {web: {"hash": h, "size": size} for web, (_d, h, size) in assets.items()}

    # 2. Upload session.
    print("[2/5] Creating assets-upload session ...")
    session = api(
        "POST",
        f"/accounts/{account_id}/workers/scripts/{WORKER_NAME}/assets-upload-session",
        {"manifest": manifest},
    )
    jwt = session["jwt"]
    buckets = session.get("buckets") or []
    print(f"      session created, {len(buckets)} bucket(s)")
    by_hash = {h: (web, disk) for web, (disk, h, _s) in assets.items()}

    # 3. Upload each bucket — wrangler ground truth (wrangler 4.171.0,
    # syncAssets): bulk mode POSTs to /workers/assets/upload?base64=true
    # with `Authorization: Bearer <session JWT>` (NO API token) and each
    # part holding the file content BASE64-encoded, named by its hash.
    print("[3/5] Uploading asset buckets ...")
    for i, bucket in enumerate(buckets, 1):
        boundary = uuid.uuid4().hex
        parts = []
        for file_hash in bucket:
            web, disk = by_hash[file_hash]
            with open(disk, "rb") as fh:
                data = fh.read()
            b64 = base64.b64encode(data).decode()
            content_type = mimetypes.guess_type(disk)[0] or "application/null"
            parts.append(
                f"--{boundary}\r\nContent-Disposition: form-data; name=\"{file_hash}\"; filename=\"{file_hash}\"\r\n"
                f"Content-Type: {content_type}\r\n\r\n{b64}\r\n".encode("utf-8")
            )
        parts.append(f"--{boundary}--\r\n".encode("utf-8"))
        result = api(
            "POST",
            f"/accounts/{account_id}/workers/assets/upload?base64=true",
            b"".join(parts),
            headers={
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "Authorization": f"Bearer {jwt}",
            },
            raw=True,
            auth=False,
        )
        jwt = result.get("jwt", jwt)
        print(f"      bucket {i}/{len(buckets)} uploaded ({len(bucket)} files)")
    if not buckets:
        print("      (no buckets returned — all files already present, or empty manifest)")

    # 4. Upload the Worker script with the assets JWT + config.
    print(f"[4/5] Uploading Worker '{WORKER_NAME}' ...")
    metadata = {
        "main_module": "worker.js",
        "compatibility_date": "2026-12-08",
        "assets": {
            "config": {
                "html_handling": "auto-trailing-slash",
                "not_found_handling": "single-page-application",
            },
            "jwt": jwt,
        },
        "bindings": [{"type": "assets", "name": "ASSETS"}],
    }
    boundary = uuid.uuid4().hex
    parts = []
    parts.append(
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"metadata\"\r\n"
        f"Content-Type: application/json\r\n\r\n{json.dumps(metadata)}\r\n".encode("utf-8")
    )
    parts.append(
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"worker.js\"; filename=\"worker.js\"\r\n"
        f"Content-Type: application/javascript+module\r\n\r\n".encode("utf-8")
        + SHIM_WORKER_JS
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    result = api(
        "PUT",
        f"/accounts/{account_id}/workers/scripts/{WORKER_NAME}",
        b"".join(parts),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        raw=True,
    )
    print(f"      uploaded: id={result.get('id')} size={result.get('script_size')} bytes")

    # 5. Enable workers.dev and print the URL (PATCH rejects API tokens:
    # 405/10405 — dashboard toggle needed the first time, then a no-op).
    print("[5/5] Enabling workers.dev subdomain ...")
    try:
        api("PATCH", f"/accounts/{account_id}/workers/scripts/{WORKER_NAME}/subdomain", {"enabled": True})
    except RuntimeError as exc:
        if "10405" in str(exc) or "405" in str(exc):
            print("      (PATCH not allowed for API tokens — enable workers.dev in the dashboard if needed)")
        else:
            raise
    try:
        status = api("GET", f"/accounts/{account_id}/workers/scripts/{WORKER_NAME}/subdomain")
        if not status.get("enabled"):
            print("      WARNING: workers.dev is DISABLED for this script — enable it in the dashboard (Workers & Pages -> hostel-management -> Settings -> Domains)")
    except RuntimeError:
        pass
    sub = api("GET", f"/accounts/{account_id}/workers/subdomain")
    subdomain = sub.get("subdomain")
    url = f"https://{WORKER_NAME}.{subdomain}.workers.dev"
    print()
    print(f"LIVE URL: {url}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
