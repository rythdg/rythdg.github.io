#!/usr/bin/env python3
"""
Local editor for this Jekyll site. Start it with bin/editor.

It runs the Jekyll preview (drafts included) on port 4000 and serves the
editor at http://127.0.0.1:4001/_editor/. Every other address on port 4001 is
passed through to the preview, so the editor can show the real site beside
the text and reload it after each save.

Uses only the Python standard library. Front matter is read with Ruby's YAML,
the same parser Jekyll uses, and written back by yaml_dump() below.
"""
import json
import mimetypes
import re
import shutil
import signal
import socket
import subprocess
import sys
import threading
import urllib.error
import urllib.request
import webbrowser
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent
EDITOR_DIR = ROOT / "editor"
IMG_DIR = ROOT / "assets" / "img"
CSS_FILE = ROOT / "css" / "style.css"
TRASH_DIR = ROOT / ".trash"  # deleted posts and projects go here, not lost

HOST = "127.0.0.1"
PORT = 4001  # the editor
JEKYLL_PORT = 4000  # the local preview of the site
LIVE_URL = "https://rythdg.github.io/"
MAX_IMAGE_WIDTH = 2000  # wider uploads are scaled down, keeping their shape
IMAGE_TYPES = {".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp"}


# --- Reading and writing site files -----------------------------------------

FRONT_MATTER = re.compile(r"\A---[ \t]*\n(.*?)^---[ \t]*$\n?(.*)\Z", re.S | re.M)

RUBY_YAML = """
require 'yaml'; require 'json'; require 'date'
texts = JSON.parse($stdin.read)
puts JSON.generate(texts.map { |t| YAML.safe_load(t, permitted_classes: [Date, Time]) || {} })
"""


def parse_yaml(texts):
    """Parse several front-matter blocks at once (one Ruby call)."""
    if not texts:
        return []
    out = subprocess.run(["ruby", "-e", RUBY_YAML], input=json.dumps(texts),
                         capture_output=True, text=True)
    if out.returncode:
        raise ValueError("Couldn't read front matter: " + out.stderr.strip()[-300:])
    return json.loads(out.stdout)


def split_file(text):
    """Return (front matter text, body) of a page, post or project."""
    match = FRONT_MATTER.match(text)
    return (match.group(1), match.group(2)) if match else ("", text)


DATE = re.compile(r"\d{4}-\d{2}-\d{2}([ T][\d:. +-]+)?")


def yaml_scalar(value, indent):
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    text = str(value)
    if DATE.fullmatch(text):  # unquoted, so YAML reads it as a date again
        return text
    if "\n" in text and not text[:1].isspace():  # block of text, e.g. a header's HTML
        pad = " " * (indent + 2)
        lines = text.rstrip("\n").split("\n")
        return "|\n" + "\n".join(pad + line if line else "" for line in lines)
    return json.dumps(text, ensure_ascii=False)  # JSON strings are valid YAML


def yaml_dump(data, indent=0):
    """Write front matter as plain, readable YAML."""
    pad = " " * indent
    lines = []
    for key, value in data.items():
        if isinstance(value, dict):
            lines += [f"{pad}{key}:", yaml_dump(value, indent + 2)]
        elif isinstance(value, list) and any(isinstance(v, (dict, list)) for v in value):
            lines.append(f"{pad}{key}:")
            for item in value:
                block = yaml_dump(item, indent + 4) if isinstance(item, dict) else yaml_scalar(item, indent + 4)
                lines.append(f"{pad}  - {block.lstrip()}")
        elif isinstance(value, list):
            lines.append(f"{pad}{key}: [{', '.join(yaml_scalar(v, indent) for v in value)}]")
        else:
            lines.append(f"{pad}{key}: {yaml_scalar(value, indent)}")
    return "\n".join(lines)


def prune(value):
    """Drop empty fields so the files stay tidy."""
    empty = ("", None, {})
    if isinstance(value, dict):
        value = {k: prune(v) for k, v in value.items()}
        return {k: v for k, v in value.items() if v not in empty}
    if isinstance(value, list):
        return [v for v in map(prune, value) if v not in empty]
    return value


def write_item(path, front, body):
    text = "---\n" + yaml_dump(prune(front)) + "\n---\n"
    body = body.strip("\n")
    path.write_text(text + ("\n" + body + "\n" if body else ""))


def kind_of(path):
    folder = path.parent.name
    return {"_posts": "post", "_projects": "project"}.get(folder, "page")


def item_paths():
    """Pages (top-level files with front matter), then posts, then projects."""
    pages = [p for p in sorted(ROOT.glob("*.md")) + sorted(ROOT.glob("*.html"))
             if p.name != "README.md" and p.read_text().startswith("---")]
    posts = sorted((ROOT / "_posts").glob("*.md"), reverse=True)
    projects = sorted((ROOT / "_projects").glob("*.md"))
    return pages + posts + projects


def summary(path, front):
    """What the sidebar needs to know about one item."""
    kind, stem = kind_of(path), path.stem
    if kind == "post":
        slug = front.get("slug") or re.sub(r"^\d{4}-\d{2}-\d{2}-", "", stem)
        url = f"/posts/{slug}/"
    elif kind == "project":
        slug, url = stem, f"/research/#{stem}"
    else:
        slug = stem
        url = front.get("permalink") or ("/" if stem == "index" else f"/{stem}/")
    return {
        "path": str(path.relative_to(ROOT)),
        "type": kind,
        "slug": slug,
        "url": url,
        "title": front.get("title") or stem,
        "draft": front.get("published") is False,
        "order": front.get("order"),
        "date": front.get("date"),
    }


def list_items():
    paths = item_paths()
    fronts = parse_yaml([split_file(p.read_text())[0] for p in paths])
    items = [summary(p, f) for p, f in zip(paths, fronts)]
    menu = re.findall(r"^\s+url:\s*(\S+)", (ROOT / "_config.yml").read_text(), re.M)
    rank = lambda i: menu.index(i["url"]) if i["type"] == "page" and i["url"] in menu else len(menu)
    return sorted(items, key=rank)  # pages in menu order; the sort keeps the rest as they were


def editable(rel):
    """Resolve a path from the browser, allowing only pages, posts and projects."""
    path = (ROOT / rel).resolve()
    allowed = path.parent in (ROOT, ROOT / "_posts", ROOT / "_projects")
    if not allowed or path.suffix not in (".md", ".html") or path.name == "README.md":
        raise ValueError(f"Not an editable file: {rel}")
    return path


def read_item(rel):
    path = editable(rel)
    front_text, body = split_file(path.read_text())
    front = parse_yaml([front_text])[0]
    return {**summary(path, front), "front": front, "body": body.strip("\n")}


def save_item(data):
    path = editable(data["path"])
    if not path.exists():
        raise ValueError("That file no longer exists.")
    write_item(path, data["front"], data["body"])
    return summary(path, prune(data["front"]))


def slugify(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "untitled"


def unique(path):
    n = 2
    while path.exists():
        path = path.with_name(f"{re.sub(r'-\d+$', '', path.stem)}-{n}{path.suffix}")
        n += 1
    return path


def new_item(data):
    """New posts and projects start as drafts."""
    title = data["title"].strip() or "Untitled"
    if data["type"] == "post":
        today = date.today().isoformat()
        path = unique(ROOT / "_posts" / f"{today}-{slugify(title)}.md")
        front = {"title": title, "date": today, "description": "", "tags": [], "published": False}
    elif data["type"] == "project":
        orders = [i["order"] for i in list_items() if isinstance(i["order"], int)]
        path = unique(ROOT / "_projects" / f"{slugify(title)}.md")
        front = {"title": title, "order": max(orders, default=0) + 10, "published": False}
    else:
        raise ValueError("Only posts and projects can be created here.")
    path.parent.mkdir(exist_ok=True)
    write_item(path, front, "")
    return summary(path, front)


def delete_item(data):
    path = editable(data["path"])
    if kind_of(path) == "page":
        raise ValueError("Pages can't be deleted from the editor.")
    TRASH_DIR.mkdir(exist_ok=True)
    shutil.move(path, unique(TRASH_DIR / path.name))
    return {"ok": True}


# --- Images -----------------------------------------------------------------

def list_images():
    files = [p for p in IMG_DIR.iterdir() if p.suffix.lower() in IMAGE_TYPES]
    files.sort(key=lambda p: p.stat().st_mtime, reverse=True)  # newest first
    return [{"name": p.name, "url": f"/assets/img/{p.name}"} for p in files]


def save_upload(name, data):
    ext = Path(name).suffix.lower()
    if ext not in IMAGE_TYPES:
        raise ValueError("Please upload a PNG, JPEG, GIF, SVG or WebP image.")
    path = unique(IMG_DIR / f"{slugify(Path(name).stem)}{ext}")
    path.write_bytes(data)
    if ext not in (".svg", ".gif"):
        info = subprocess.run(["sips", "-g", "pixelWidth", str(path)], capture_output=True, text=True)
        width = int((re.search(r"pixelWidth: (\d+)", info.stdout) or [0, 0])[1])
        if width > MAX_IMAGE_WIDTH:
            subprocess.run(["sips", "--resampleWidth", str(MAX_IMAGE_WIDTH), str(path)], capture_output=True)
    return {"url": f"/assets/img/{path.name}"}


# --- Site-wide style (variables at the top of css/style.css) ----------------

SETTINGS = {"accent": "--accent", "linkHover": "--link-hover", "muted": "--muted",
            "textSize": "--text-size", "textWidth": "--text-width"}
COLOURS = ("accent", "linkHover", "muted")
COLOUR = re.compile(r"#[0-9a-fA-F]{6}")
PIXELS = re.compile(r"\d{1,4}px")


def read_settings():
    css = CSS_FILE.read_text()
    return {key: re.search(rf"{var}:\s*([^;]+);", css)[1].strip() for key, var in SETTINGS.items()}


def save_settings(data):
    css = CSS_FILE.read_text()
    for key, var in SETTINGS.items():
        value = str(data.get(key, "")).strip()
        valid = COLOUR if key in COLOURS else PIXELS
        if not valid.fullmatch(value):
            raise ValueError(f"Not a valid value for {key}: {value!r}")
        css = re.sub(rf"({var}:\s*)[^;]+;", rf"\g<1>{value};", css, count=1)
    CSS_FILE.write_text(css)
    return read_settings()


# --- Publishing with git ----------------------------------------------------

def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True)


def list_changes():
    """Files that differ from what was last published."""
    fields = git("status", "--porcelain", "-z", "-uall").stdout.split("\0")
    files = []
    while fields:
        entry = fields.pop(0)
        if not entry:
            continue
        code, rel = entry[:2], entry[3:]
        if code[0] in "RC":
            fields.pop(0)  # a rename also lists the old name
        status = "new" if code == "??" or "A" in code else "deleted" if "D" in code else "changed"
        path = ROOT / rel
        files.append({"path": rel, "status": status, "size": path.stat().st_size if path.exists() else 0})
    ahead = git("rev-list", "--count", "@{u}..HEAD").stdout.strip()
    return {"files": files, "ahead": int(ahead or 0)}


def publish(data):
    paths, message = data.get("paths") or [], (data.get("message") or "").strip() or "Update site"
    if paths:
        for step in (("add", "-A", "--", *paths), ("commit", "-m", message)):
            out = git(*step)
            if out.returncode:
                raise ValueError((out.stderr or out.stdout).strip())
    out = git("push")
    if out.returncode:
        raise ValueError("Saved a commit, but pushing to GitHub failed:\n" + out.stderr.strip())
    return {"ok": True, "liveUrl": LIVE_URL}


# --- The Jekyll preview -----------------------------------------------------

class Preview:
    """Runs `jekyll serve --unpublished` and watches its output for rebuilds."""

    def __init__(self):
        self.builds = 0  # finished builds; the editor reloads its preview when this changes
        self.error = None
        self.process = None

    def start(self):
        command = ["bundle", "exec", "jekyll", "serve", "--unpublished",
                   "--host", HOST, "--port", str(JEKYLL_PORT)]
        self.process = subprocess.Popen(command, cwd=ROOT, text=True, bufsize=1,
                                        stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        threading.Thread(target=self.watch, daemon=True).start()

    def watch(self):
        for line in self.process.stdout:
            print("  jekyll |", line, end="")
            if "Regenerating:" in line:
                self.error = None
            elif "done in" in line:
                self.builds += 1
            elif re.search(r"\b(Error|Exception)\b", line):
                self.error = line.strip()
                self.builds += 1
        self.error = "The preview stopped. Close this tab and run bin/editor again."

    def stop(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()


preview = Preview()


# --- HTTP -------------------------------------------------------------------

class NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None  # pass redirects on to the browser instead of following them


jekyll = urllib.request.build_opener(NoRedirects)

GET_API = {
    "items": lambda q: {"items": list_items(), "liveUrl": LIVE_URL},
    "item": lambda q: read_item(q["path"][0]),
    "images": lambda q: list_images(),
    "settings": lambda q: read_settings(),
    "changes": lambda q: list_changes(),
    "build": lambda q: {"builds": preview.builds, "error": preview.error},
}
POST_API = {
    "save": save_item,
    "new": new_item,
    "delete": delete_item,
    "settings": save_settings,
    "publish": publish,
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # keep the terminal for Jekyll's messages

    def trusted(self):
        """Only this machine, and only requests made by the editor page itself."""
        host_ok = self.headers.get("Host", "") in (f"{HOST}:{PORT}", f"localhost:{PORT}")
        return host_ok and (self.command == "GET" or self.headers.get("X-Editor") == "1")

    def send(self, status, body, content_type="application/json", headers=()):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, base, rel):
        path = (base / unquote(rel)).resolve()
        if base not in path.parents or not path.is_file():
            return self.send(404, {"error": "Not found"})
        self.send(200, path.read_bytes(), mimetypes.guess_type(path.name)[0] or "application/octet-stream")

    def api(self, table, name, *args):
        if name not in table:
            return self.send(404, {"error": f"Unknown request: {name}"})
        try:
            self.send(200, table[name](*args))
        except Exception as error:  # report any failure to the editor page
            self.send(400, {"error": str(error)})

    def do_GET(self):
        if not self.trusted():
            return self.send(403, {"error": "Forbidden"})
        url = urlparse(self.path)
        if url.path in ("/_editor", "/_editor/"):
            return self.send_file(EDITOR_DIR, "index.html")
        if url.path.startswith("/_editor/"):
            return self.send_file(EDITOR_DIR, url.path[len("/_editor/"):])
        if url.path.startswith("/_img/"):  # straight from disk, so new uploads show at once
            return self.send_file(IMG_DIR, url.path[len("/_img/"):])
        if url.path.startswith("/_api/"):
            return self.api(GET_API, url.path[len("/_api/"):], parse_qs(url.query))
        self.proxy()

    def do_POST(self):
        if not self.trusted():
            return self.send(403, {"error": "Forbidden"})
        url = urlparse(self.path)
        name = url.path[len("/_api/"):]
        raw = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if name == "upload":
            filename = parse_qs(url.query).get("name", ["image.png"])[0]
            return self.api({"upload": save_upload}, name, filename, raw)
        self.api(POST_API, name, json.loads(raw or b"{}"))

    def proxy(self):
        """Pass a request through to the Jekyll preview."""
        try:
            response = jekyll.open(f"http://{HOST}:{JEKYLL_PORT}{self.path}", timeout=15)
        except urllib.error.HTTPError as error:
            response = error  # 404s and redirects still have a useful body and headers
        except urllib.error.URLError:
            message = b"<p style='font:16px sans-serif;color:#888;padding:2rem'>The preview is starting...</p>"
            return self.send(503, message, "text/html")
        headers = []
        if response.headers.get("Location"):
            headers.append(("Location", re.sub(r"^https?://[^/]+", "", response.headers["Location"])))
        status = getattr(response, "status", None) or response.code
        self.send(status, response.read(), response.headers.get("Content-Type", "text/html"), headers)


def port_in_use(port):
    with socket.socket() as sock:
        return sock.connect_ex((HOST, port)) == 0


def main():
    busy = [p for p in (PORT, JEKYLL_PORT) if port_in_use(p)]
    if busy:
        sys.exit(f"Port {busy[0]} is already in use. Is the editor or another preview already running?")
    # Closing the terminal or being stopped should also stop the preview.
    for sig in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, lambda *_: sys.exit(0))
    preview.start()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    address = f"http://{HOST}:{PORT}/_editor/"
    print(f"\n  Editor: {address}\n  Stop it with Ctrl+C.\n")
    if "--no-browser" not in sys.argv:
        threading.Timer(1, webbrowser.open, [address]).start()
    try:
        server.serve_forever()
    except (KeyboardInterrupt, SystemExit):
        pass
    finally:
        preview.stop()
        server.server_close()


if __name__ == "__main__":
    main()
