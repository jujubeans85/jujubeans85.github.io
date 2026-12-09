#!/usr/bin/env python3
"""Build one standalone static guide with standard-library Python 3.8+."""
import argparse
import binascii
import hashlib
import json
import math
import re
import struct
import tempfile
import zlib
import zipfile
from html import escape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlencode, urlsplit

HERE = Path(__file__).resolve().parent
DEFAULT_ART = "Abstract field-guide print with a warm sun and layered hills."
MODES = ("walking", "driving", "bicycling", "transit")
SAFE_ID = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
PUBLIC_URL = "https://www.google.com/maps/dir/?"
THEME_COLORS = {"": ("#fff6e9", "#241d25"), "sunset": ("#fff4e9", "#23151f")}


def need(obj, key):
    value = obj.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Please supply a non-empty " + key)
    return value.strip()


def web_url(value, name):
    parts = urlsplit(value)
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.password:
        raise ValueError(name + " needs an HTTPS URL without credentials")
    return value


def decode_source(config):
    if not isinstance(config, dict):
        raise ValueError("guide.json must contain an object")
    name = need(config, "name")
    settings = dict(config["guide"])
    for field in ("monogram", "region", "subtitle"):
        settings[field] = need(settings, field)
    origin = config["origin"]
    label, query = need(origin, "label"), need(origin, "mapQuery")
    mode = origin.get("travelMode", "walking")
    if mode not in MODES:
        raise ValueError("origin.travelMode must be " + ", ".join(MODES))
    settings.setdefault("originLabel", label)
    settings.setdefault("guideLabel", "Field guide")
    settings.setdefault("notesLabel", "Field notes")
    settings.setdefault("notesHeading", "Field notes")
    settings.setdefault("noteHeading", "What to look for")
    settings.setdefault("notesSourceLabel", "Field note source")
    settings.setdefault("routesHeading", "Routes from " + label)
    settings.setdefault("routeIntro", "Each route starts at " + label + ".")
    settings.setdefault("footerRegion", settings["region"])
    settings.setdefault("heroAlt", DEFAULT_ART)
    if not all(isinstance(val, str) for key, val in settings.items() if key != "categoryOrder"):
        raise ValueError("Guide labels must be text")
    if settings.get("skin", "") not in ("", "sunset"):
        raise ValueError("guide.skin can be sunset or omitted")
    if settings.get("skin") == "sunset" and not config.get("cover"):
        raise ValueError("Add a local cover image to use the sunset background")
    def directions(stops):
        params = {"api": "1", "origin": query, "destination": stops[-1], "travelmode": mode}
        if len(stops) > 1:
            params["waypoints"] = "|".join(stops[:-1])
        return PUBLIC_URL + urlencode(params)
    places, by_id, destinations = [], {}, {}
    for raw in config["places"]:
        place = {key: need(raw, key) for key in ("id", "title", "town", "category", "summary", "arrival", "access")}
        ident = place["id"]
        if not SAFE_ID.fullmatch(ident) or ident in by_id:
            raise ValueError("IDs must be unique lower-case words joined by hyphens: " + ident)
        by_id[ident] = place
        place["source"] = web_url(need(raw, "source"), ident + ".source")
        if "restricted" in raw and not isinstance(raw["restricted"], bool):
            raise ValueError(ident + ".restricted must be true or false")
        if raw.get("restricted"):
            place.update(restricted=True, map=web_url(need(raw, "map"), ident + ".map"))
        else:
            destinations[ident] = need(raw, "destination")
            place["directions"] = directions([destinations[ident]])
        if "note" in raw:
            place["geo"] = need(raw, "note")
        for field, target in (("noteSource", "geoSource"), ("extra", "extra")):
            if field in raw:
                place[target] = web_url(need(raw, field), ident + "." + field)
        if "extraLabel" in raw:
            place["extraLabel"] = need(raw, "extraLabel")
        places.append(place)
    if not places:
        raise ValueError("Include at least one place")
    categories = list(dict.fromkeys(p["category"] for p in places))
    if "notesFilter" in settings:
        categories.append(need(settings, "notesFilter"))
    order = settings.get("categoryOrder", [])
    if not isinstance(order, list) or not all(isinstance(item, str) and item.strip() for item in order):
        raise ValueError("categoryOrder must be an array of labels")
    settings["categoryOrder"] = list(dict.fromkeys(order + categories))
    routes = []
    for raw in config.get("routes", []):
        ids = raw.get("stops")
        if not isinstance(ids, list) or not 1 <= len(ids) <= 4 or not all(isinstance(i, str) and i in destinations for i in ids):
            raise ValueError("Route stops must list one to four public place IDs in visiting order")
        routes.append(dict(title=need(raw, "title"), summary=need(raw, "summary"),
                           url=directions([destinations[i] for i in ids])))
    notes = []
    for raw in config.get("notes", []):
        note = dict(term=need(raw, "term"), description=need(raw, "description"))
        if raw.get("source"):
            note["source"] = web_url(need(raw, "source"), "Note source")
        notes.append(note)
    return dict(name=name, guide=settings, places=places, routes=routes, geology=notes)


def png_art(width, height):
    """A small screen-print illustration. Scanline shapes need no image library."""
    def rgb(code):
        return bytes.fromhex(code)
    rows = bytearray()
    palette = [rgb(x) for x in ("f6cb8e", "f4a279", "d17467", "923f58", "64466d", "374d68")]
    navy, sun = rgb("354963"), rgb("ffdf86")
    hills = [[int(height * (base + .055 * math.sin(x / width * 5.5 + i * .85)
                                          + .020 * math.sin(x / width * 12 + i)))
              for x in range(width)] for i,base in enumerate((.45, .55, .66, .76, .87))]
    radius = int(min(width, height) * .14)
    sx, sy = int(width * .69), int(height * .27)
    for y in range(height):
        row = bytearray()
        for x in range(width):
            k = sum(y >= h[x] for h in hills)
            color = palette[k]
            if not k and (x - sx)**2 + (y - sy)**2 < radius**2:
                color = sun
            if k > 1 and x > width * .55 and y == hills[k-1][x] + 4:
                color = navy
            row.extend(color)
        rows.append(0)
        rows.extend(row)
    def chunk(tag, payload):
        size = struct.pack(">I", len(payload))
        crc = struct.pack(">I", binascii.crc32(tag + payload) & 0xffffffff)
        return size + tag + payload + crc
    header = struct.pack(">2I5B", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")


class Page(HTMLParser):
    """Use the published shell, substituting each marked gift label in the HTML."""
    VOID = set("area base br col embed hr img input link meta param source track wbr".split())

    def __init__(self, data, hero, public_url, language):
        super().__init__(convert_charrefs=False)
        self.data, self.settings = data, data["guide"]
        self.hero, self.public_url, self.language = hero, public_url, language
        self.output = []
        self.replacing = 0

    def handle_starttag(self, tag, pairs):
        attrs = dict(pairs)
        if self.replacing:
            if tag not in self.VOID:
                self.replacing += 1
            return
        if tag == "meta":
            if attrs.get("name") == "theme-color": return
            if attrs.get("property","").startswith("og:") or attrs.get("name") == "description":
                return
        if tag == "link" and attrs.get("rel") == "canonical":
            return
        if tag == "html":
            attrs["lang"] = self.language
        if tag == "body":
            attrs.pop("data-skin", None)
            style = [item for item in attrs.pop("style", "").split(";")
                     if item.strip() and item.split(":", 1)[0].strip() != "--guide-backdrop"]
            if self.settings.get("skin") == "sunset":
                attrs["data-skin"] = "sunset"
                style.append(f"--guide-backdrop:url('{self.hero}')")
            if style:
                attrs["style"] = ";".join(style)
        if "cover-image" in attrs.get("class", "").split():
            attrs.pop("width", None)
            attrs.pop("height", None)
            attrs.update(src=self.hero, alt=self.settings["heroAlt"])
            if self.hero == "share.png":
                attrs.update(width="1000", height="530")
        if tag == "a" and "brand" in attrs.get("class", "").split():
            attrs["aria-label"] = self.data["name"] + " home"
        self.output.append("<" + tag + "".join(" " + name + ('="' + escape(value, quote=True) + '"' if value is not None else "") for name, value in attrs.items()) + ">")
        replace = self.data["name"] if tag == "title" or attrs.get("id") == "guide-name" else self.settings.get(attrs.get("data-guide"))
        if replace is not None:
            self.output.append(escape(replace))
            self.replacing = 1

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in self.VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if self.replacing:
            self.replacing -= 1
            if self.replacing:
                return
        if tag == "head":
            name, desc = escape(self.data["name"], quote=True), escape(self.settings["subtitle"], quote=True)
            light, dark = THEME_COLORS[self.settings.get("skin", "")]
            self.output.extend([f'<meta name="theme-color" content="{light}" media="(prefers-color-scheme: light)">',f'<meta name="theme-color" content="{dark}" media="(prefers-color-scheme: dark)">', f'<meta name="description" content="{desc}">',f'<meta property="og:title" content="{name}">',
                                f'<meta property="og:description" content="{desc}">','<meta property="og:type" content="website">'])
            if self.public_url:
                base = escape(self.public_url, quote=True)
                self.output.extend([f'<link rel="canonical" href="{base}">',f'<meta property="og:url" content="{base}">',
                                    f'<meta property="og:image" content="{base}{escape(self.hero, quote=True)}">',f'<meta property="og:image:alt" content="{escape(self.settings["heroAlt"], quote=True)}">'])
        self.output.append("</" + tag + ">")

    def handle_data(self, text):
        if not self.replacing: self.output.append(text)
    def handle_entityref(self, name):
        self.handle_data("&" + name + ";")
    def handle_charref(self, name):
        self.handle_data("&#" + name + ";")
    def handle_decl(self, decl):
        self.output.append("<!" + decl + ">")


def runtime_folder(explicit):
    candidates = [explicit] if explicit else [HERE / "runtime", HERE.parent / "gifts"]
    for candidate in candidates:
        if all((candidate / f).is_file() for f in ("index.html", "styles.css", "app.js", "sw.js")):
            return candidate.resolve()
    raise ValueError("Missing guide runtime: use the full starter ZIP or the gift-kit folder inside the Git repository")


def build(config_path, output, runtime, public_url):
    config = json.loads(config_path.read_text(encoding="utf-8"))
    data = decode_source(config)
    if public_url:
        public_url = web_url(public_url, "Published folder")
        parts = urlsplit(public_url)
        if parts.query or parts.fragment:
            raise ValueError("The published folder URL cannot contain a query string or fragment")
        public_url = public_url.rstrip("/") + "/"
    language = config.get("language", "en-AU")
    if not isinstance(language,str) or not re.fullmatch(r"[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*", language):
        raise ValueError("language must be a language tag such as en-AU")
    if output == runtime or output in runtime.parents or output == config_path.parent or output in config_path.parents:
        raise ValueError("Choose a separate output folder")
    marker = ".gift-guide-build.json"
    if output.exists() and not output.is_dir():
        raise ValueError("Output path is a file")
    old = set()
    if output.is_dir() and any(output.iterdir()):
        if not (output / marker).is_file():
            raise ValueError("Choose an empty output folder, or one created by this builder")
        old = set(json.loads((output / marker).read_text()))
        if not all(isinstance(name, str) and re.fullmatch(r"[a-zA-Z0-9_.-]+",name) and name not in (".","..") for name in old):
            raise ValueError("Invalid output file list")
    files = {name: (runtime / name).read_bytes() for name in ("app.js", "styles.css")}
    hero = "share.png"
    if config.get("cover"):
        cover = (config_path.parent / config["cover"]).resolve()
        if cover.parent != config_path.parent and config_path.parent not in cover.parents:
            raise ValueError("The cover must be within the guide folder")
        content = cover.read_bytes()
        if content.startswith(b"\x89PNG\r\n\x1a\n"):
            ext = "png"
        elif content.startswith(b"\xff\xd8\xff"):
            ext = "jpg"
        elif content[:4] == b"RIFF" and content[8:12] == b"WEBP":
            ext = "webp"
        else:
            raise ValueError("Cover format must be WebP, JPEG or PNG")
        hero = "cover." + ext
        if not config["guide"].get("heroAlt"):
            raise ValueError("Add guide.heroAlt describing your cover")
        files[hero] = content
    else:
        files["share.png"] = png_art(1000, 530)
    icons = []
    for size in (180,192,512):
        file = "icon-%d.png" % size
        files[file] = png_art(size,size)
        if size != 180:
            icons.append(dict(src=file, sizes=f"{size}x{size}", type="image/png", purpose="any"))
    settings = data["guide"]
    theme_color = THEME_COLORS[settings.get("skin", "")][0]
    manifest = dict(id="./",name=data["name"],short_name=settings["monogram"],description=settings["subtitle"],
                    lang=language, scope="./",start_url="./",display="standalone",background_color=theme_color,theme_color=theme_color,icons=icons)
    files["manifest.webmanifest"] = json.dumps(manifest,ensure_ascii=False,indent=2).encode()
    files["data.js"] = ("window.COAST_DATA = " + json.dumps(data,ensure_ascii=False,indent=2) + ";\n").encode()
    page = Page(data,hero,public_url,language)
    page.feed((runtime / "index.html").read_text(encoding="utf-8"))
    page.close()
    files["index.html"] = "".join(page.output).encode()
    version = hashlib.sha256(b"".join(files[k] for k in sorted(files))).hexdigest()[:16]
    sw = (runtime / "sw.js").read_text(encoding="utf-8")
    sw,revisions = re.subn(r"(?m)^const cacheName = prefix \+ ['\"][^'\"]+['\"];", "const cacheName = prefix + '" + version + "';",sw)
    sw,asset_lists = re.subn(r"(?m)^const assets = \[[^;]+\];","const assets = " + json.dumps(sorted(files)) + ";",sw)
    if revisions != 1 or asset_lists != 1:
        raise ValueError("Unrecognised worker template")
    files["sw.js"] = sw.encode()
    output.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output) as staging:
        tmp = Path(staging)
        for name, content in files.items():
            if (output / name).exists() and name not in old:
                raise ValueError("Existing file is not part of a previous build: " + name)
            (tmp / name).write_bytes(content)
        for name in files:
            (tmp / name).replace(output / name)
        for stale in old - set(files):
            if (output / stale).is_file():
                (output / stale).unlink()
        (tmp / marker).write_text(json.dumps(sorted(files)),encoding="utf-8")
        (tmp / marker).replace(output / marker)
    return data


def package(config_path, runtime, destination):
    """Make a fresh source ZIP, including a runnable example built by this script."""
    with tempfile.TemporaryDirectory() as folder:
        temp = Path(folder)
        demo = temp / "runtime"
        data = build(config_path, demo, runtime, "")
        source = json.loads(config_path.read_text(encoding="utf-8"))
        cover_name = None
        if source.get("cover"):
            # Embed a safe fixed filename even when the input points into a subfolder.
            cover_name = next(p.name for p in demo.glob("cover.*"))
            source["cover"] = cover_name
        destination.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as handle:
            archive = Path(handle.name)
        try:
            with zipfile.ZipFile(archive, "w") as out:
                # Stable metadata makes an unchanged starter byte-for-byte reproducible.
                def add(name, payload):
                    info = zipfile.ZipInfo("Pocket-Field-Guide-Starter/" + name)
                    info.external_attr = 0o644 << 16
                    out.writestr(info, payload, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
                for name in ("build.py", "README.md"):
                    add(name, (HERE / name).read_bytes())
                add("guide.json", (json.dumps(source, ensure_ascii=False, indent=2) + "\n").encode())
                if cover_name:
                    add(cover_name, (demo / cover_name).read_bytes())
                for file in sorted(demo.iterdir()):
                    if file.is_file() and not file.name.startswith("."):
                        add("runtime/" + file.name, file.read_bytes())
            archive.replace(destination)
        finally:
            if archive.exists():
                archive.unlink()
    return data

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config",type=Path,nargs="?",default=HERE / "guide.json")
    parser.add_argument("--out",type=Path,default=HERE / "site")
    parser.add_argument("--runtime",type=Path)
    parser.add_argument("--url",help="Final HTTPS folder URL for the share preview")
    parser.add_argument("--package", metavar="ZIP", type=Path, help="Package this guide, runtime and builder as a reusable source ZIP")
    args = parser.parse_args()
    try:
        config = args.config.resolve()
        runtime = runtime_folder(args.runtime)
        if args.package:
            if args.package.suffix.lower() != ".zip":
                raise ValueError("--package needs a .zip filename")
            data = package(config, runtime, args.package.resolve())
            print(f"Packaged {data['name']} starter at {args.package}")
            return
        data = build(config, args.out.resolve(), runtime, args.url)
    except (KeyError, ValueError, TypeError, AttributeError, OSError) as exc:
        parser.exit(1,"Guide build: " + str(exc) + "\n")
    print(f"Built {data['name']} with {len(data['places'])} places in {args.out}")
if __name__ == "__main__":
    main()
