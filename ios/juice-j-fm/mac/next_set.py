"""Build a fresh private 9+3 Spotify edition, choosing unsaved wildcard tracks by liked artists."""
import base64
import csv
from datetime import datetime
import fcntl
import hashlib
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import random
import secrets
import time
from urllib import error, parse, request
import webbrowser

REDIRECT = "http://127.0.0.1:8863/callback"
API = "https://api.spotify.com/v1/"
ROOT = Path.home() / "Music" / "JUICE J FM"
AUTH = "https://accounts.spotify.com/"


def http(url, method="GET", payload=None, headers=None):
    req = request.Request(url, data=payload, method=method, headers=headers or {})
    try:
        with request.urlopen(req, timeout=25) as result:
            return json.load(result)
    except error.HTTPError as exc:
        delay = exc.headers.get("Retry-After")
        note = f" Try again in {delay} seconds." if delay else ""
        raise RuntimeError(f"Spotify returned HTTP {exc.code} for {parse.urlparse(url).path}.{note}") from exc


def login(client):
    state, verifier = secrets.token_urlsafe(24), secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    params = dict(client_id=client, response_type="code", redirect_uri=REDIRECT, state=state,
                  scope="user-read-private user-library-read playlist-read-private playlist-modify-private",
                  code_challenge_method="S256", code_challenge=challenge)
    answer = {}
    class Callback(BaseHTTPRequestHandler):
        def do_GET(self):
            url = parse.urlparse(self.path)
            args = parse.parse_qs(url.query)
            if url.path != "/callback" or args.get("state") != [state]:
                self.send_error(400)
                return
            answer.update(args)
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"Return to JUICE J FM on your Mac.")
        def log_message(self, *args):
            pass
    with HTTPServer(("127.0.0.1", 8863), Callback) as server:
        server.timeout = 1
        url = AUTH + "authorize?" + parse.urlencode(params)
        print("Authorise JUICE J FM in the browser. If it did not open, visit", url)
        webbrowser.open(url)
        until = time.monotonic() + 180
        while not answer and time.monotonic() < until:
            server.handle_request()
    if "code" not in answer:
        raise RuntimeError("Spotify authorisation cancelled or timed out.")
    data = parse.urlencode(dict(grant_type="authorization_code", code=answer["code"][0],
                                redirect_uri=REDIRECT, client_id=client, code_verifier=verifier)).encode()
    return http(AUTH+"api/token", "POST", data, {"Content-Type":"application/x-www-form-urlencoded"})["access_token"]


def api_for(token):
    def api(path, method="GET", body=None, **params):
        url = API + path + ("?" + parse.urlencode(params) if params else "")
        payload = json.dumps(body).encode() if body is not None else None
        return http(url, method, payload, {"Authorization":"Bearer "+token, "Content-Type":"application/json"})
    return api


def valid(track):
    return (track and (track.get("uri") or "").startswith("spotify:track:")
            and track.get("is_playable", True) and not track.get("restrictions")
            and track.get("artists"))


def choose(api):
    first = api("me/tracks", limit=50)
    size = first["total"]
    offsets = list(range(50, size, 50))
    pages = [first] + [api("me/tracks", limit=50, offset=o) for o in random.sample(offsets, min(len(offsets), 3))]
    pool = {}
    for page in pages:
        for entry in page["items"]:
            t = entry.get("track") or entry.get("item")
            if valid(t):
                pool[t["uri"]] = t
    if len(pool) < 9:
        raise ValueError("This format needs nine distinct playable Liked Songs.")
    anchors = random.sample(list(pool.values()), 9)
    selected = {t["uri"] for t in anchors}
    extras = []
    artists = list(dict.fromkeys(a["name"] for t in anchors for a in t["artists"]))
    random.shuffle(artists)
    for name in artists[:10]:
        query = 'artist:"' + name.replace('"', '') + '"'
        hits = api("search", q=query, type="track", limit=10)["tracks"]["items"]
        candidates = [t for t in hits if valid(t) and t["uri"] not in selected and t["uri"] not in pool]
        if not candidates:
            continue
        saved = api("me/library/contains", uris=",".join(t["uri"] for t in candidates))
        if len(saved) != len(candidates):
            raise ValueError("Spotify returned an incomplete library check.")
        choices = [t for t, liked in zip(candidates,saved) if not liked]
        if choices:
            item = random.choice(choices)
            extras.append(item)
            selected.add(item["uri"])
            if len(extras) == 3:
                break
    if len(extras) < 3:
        raise ValueError("Too few unsaved discoveries this draw. Run again to pick other seed artists.")
    ordered = []
    for i, wildcard in enumerate(extras):
        ordered.extend(anchors[3*i:3*i+3])
        ordered.append(wildcard)
    return [dict(name=t["name"], artist=", ".join(a["name"] for a in t["artists"]), uri=t["uri"],
                 url=t["external_urls"]["spotify"], kind="wildcard" if i%4==3 else "liked")
            for i,t in enumerate(ordered)]


def atomic(path, item):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(item, ensure_ascii=False, indent=2))
    temp.replace(path)


def find_draft(api, name):
    offset = 0
    while True:
        page = api("me/playlists", limit=50, offset=offset)
        for item in page["items"]:
            if item and item["name"] == name:
                return item
        if not page.get("next"):
            return None
        offset += len(page["items"])


def write_edition(api, draft, pending):
    if not draft.get("playlist"):
        # A prior create can succeed even if the client never receives its response.
        target = find_draft(api, draft["name"])
        if not target:
            target = api("me/playlists", "POST", {"name":draft["name"], "public":False,
                         "description":"Nine Liked Songs, three unsaved wildcard cuts. Mic breaks before 4, 8 and 12."})
        draft["playlist"] = {"id":target["id"], "url":target["external_urls"]["spotify"]}
        atomic(pending, draft)
    path = "playlists/"+draft["playlist"]["id"]+"/items"
    expected = [t["uri"] for t in draft["tracks"]]
    def read_order():
        page = api(path, limit=50)
        return [(r.get("item") or r.get("track") or {}).get("uri") for r in page["items"]], page.get("total")
    actual, total = read_order()
    if not actual and total == 0:
        api(path, "POST", {"uris":expected})
        actual, total = read_order()
    if actual != expected or total != len(expected):
        raise RuntimeError("The playlist differs from this draft. Nothing was overwritten. Inspect it in Spotify.")
    return draft


def main():
    ROOT.mkdir(parents=True, exist_ok=True)
    with (ROOT/"station.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX|fcntl.LOCK_NB)
        config = ROOT / "client-id.txt"
        client = config.read_text().strip() if config.exists() else input("Your Spotify developer app Client ID: ").strip()
        if not client:
            raise ValueError("A Spotify client ID is required.")
        api = api_for(login(client))
        config.write_text(client)
        user = api("me")
        account = user.get("account_id") or user.get("id")
        if not account:
            raise RuntimeError("Could not identify the signed-in Spotify account.")
        pending = ROOT / "pending-edition.json"
        if pending.exists():
            draft = json.loads(pending.read_text())
            if draft["account"] != account:
                raise ValueError("Sign in to the Spotify account that started this edition.")
            print("Finishing the saved edition.")
        else:
            stamp = datetime.now().strftime("%Y-%m-%d %H.%M.%S")
            draft = {"account":account, "name":f"JUICE J FM • {stamp} · {secrets.token_hex(2)}", "tracks":choose(api)}
            atomic(pending, draft)
        write_edition(api, draft, pending)
        target = ROOT / draft["name"]
        target.mkdir(exist_ok=True)
        atomic(target/"edition.json", draft)
        with (target/"tracklist.csv").open("w", newline="", encoding="utf-8-sig") as f:
            writer = csv.writer(f)
            writer.writerow(["position","artist","title","pick","uri","url","mic_break_before"])
            for i,t in enumerate(draft["tracks"],1):
                writer.writerow([i,t["artist"],t["name"],t["kind"],t["uri"],t["url"],"yes" if i%4==0 else ""])
        pending.unlink()
        print("Verified all 12 tracks.", draft["playlist"]["url"], "Add your three saved voice files before tracks 4, 8 and 12.", sep="\n")
        webbrowser.open(draft["playlist"]["url"])


if __name__ == "__main__":
    try:
        main()
    except BlockingIOError:
        raise SystemExit("Another edition builder is already running.")
    except (ValueError, RuntimeError, OSError) as problem:
        raise SystemExit(str(problem))
