#!/usr/bin/env python3
"""Makes a folder of sample files for looking at Studio, and can send it to a running daemon.

Everything is made here, except pictures from The Met's open access collection (CC0), which --pictures downloads. Nothing
downloaded is meant to be committed.

  demo_library.py make DIR [--pictures] [--system-fonts]
  demo_library.py send DIR --url http://127.0.0.1:PORT --token-file FILE
"""
import argparse, concurrent.futures as cf, io, json, math, pathlib, shutil, struct, subprocess, sys, urllib.request, uuid, wave, zipfile

MET = {  # object number: (title, folder, tags)
    45434: ("神奈川冲浪里", "版画", "ukiyo-e,蓝色"), 436535: ("丝柏与麦田", "绘画", "油画,黄色"),
    437133: ("圣阿德雷斯的花园", "绘画", "油画,海边"), 437881: ("持水壶的年轻女子", "绘画", "油画,光线"),
    753996: ("几何纹样设计稿", "纹样", "几何,蓝色"), 468425: ("仿丝纹样残片", "纹样", "织物,红色"),
    468295: ("仿丝挂毯", "纹样", "织物,红色"), 208146: ("墙纸", "纹样", "植物,绿色"),
    186072: ("蓝金玻璃瓶", "器物", "玻璃,蓝色"), 559149: ("玻璃瓶残片", "器物", "玻璃,蓝色"),
    906208: ("青花大碗", "器物", "陶瓷"), 450934: ("铭文陶碗", "器物", "陶瓷"),
    1717: ("靠背椅", "器物", "家具"), 703054: ("科林斯头盔", "器物", "金属,绿色"),
    125953: ("和服", "服装", "织物,红色"), 159244: ("黄裙", "服装", "黄色"), 159482: ("红外套", "服装", "红色"),
    261809: ("贝尼哈桑的石柱", "照片", "建筑,黑白"), 282040: ("云与地平线", "照片", "风景,黑白"),
    267087: ("水边", "照片", "风景,黑白"), 456314: ("萝卜、种子和花", "植物", "插画"),
    360446: ("植物习作", "植物", "插画"), 827080: ("旧地图", "版画", "地图"),
}
NOTES = [
    ("关于留白", "文字", "排版", "留白不是空着，是把注意力让给别处。\n\n- 先放最重要的一件，再决定它周围要多安静\n- 两件东西靠得越近，越像一句话\n- 边距比字号先定"),
    ("访谈提纲：独立书店", "文字", "调研", "## 想弄清楚的三件事\n\n1. 为什么是这条街\n2. 选书的人怎么决定不卖什么\n3. 晚上八点以后谁会来\n\n> 不要问“你觉得生意怎么样”，问“上周卖得最好的是哪一本”。"),
    ("海报配色备忘", "文字", "颜色", "| 用途 | 颜色 |\n|---|---|\n| 底 | #F4F1EA |\n| 字 | #16211D |\n| 强调 | #E4572E |\n\n强调色只用一次。"),
    ("一句话记录", "文字", "想法", "好的标签系统，是半年以后还记得自己会怎么叫它。"),
    ("噪点着色器", "代码", "shader", "```glsl\nfloat hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }\n\nfloat grain(vec2 uv, float t) {\n  return mix(0.94, 1.0, hash(uv * 900.0 + t));\n}\n```"),
]
# A piece to read, with pictures from the library. {名字} becomes the address of that item.
DOCUMENT = ("把店开慢一点", "一本讲独立书店的小册子：为什么每天只上三本新书，晚上八点以后谁会来。", """街角那家店开了十一年，招牌换过一次，书架从来没有换过。店主说，来的人记得第三排左边那本蓝色的书在哪里，比记得店名更要紧。

这本小册子想回答一个问题：**一家店怎样靠“少”活下来**。我们去了四次，每次待到打烊，把看到的写在这里。

## 一天只上三本

> 我每天只上架三本新书，多了就没人看了。

第一次听到这句话，以为是玩笑。第二次去，新书台上真的只有三本：一本摄影集、一本菜谱、一本关于地图的薄书。每本旁边压着一张手写的纸，说清楚为什么是它。

这不是惜售。店主算过一笔账：

| 做法 | 每周上新 | 当周卖出 | 退回去的 |
|---|---:|---:|---:|
| 开店头两年 | 60 | 21 | 34 |
| 改成每天三本 | 18 | 15 | 2 |

上得少，写得出推荐语；写得出推荐语，才有人停下来。

![水边，十九世纪的照片。店里那本摄影集的第一页就是它。](weft://asset/{水边})

## 晚上八点以后

八点以后灯会暗一格。来的多半是附近下班的人，坐下看二十分钟就走，不一定买。店主不催，只在他们起身的时候说一句“明天有新的”。

我们数了一周：

- 八点前进店的人里，四成会买
- 八点后只有一成会买，但**一半的人第二天又来了**
- 第二天来的人里，七成会买

所以八点以后卖的不是书，是第二天。

## 照着做，先做这三件

- [x] 量一量你的新书台，只留三个位置
- [ ] 给每一本写一句“为什么是它”，写不出来就不上
- [ ] 晚上把灯调暗一格，看看谁会留下来

## 颜色怎么定

封面用的是店里那只碗的颜色。底色取碗的胎，字用最深的青，只有一处红，留给日期。

```css
:root {
  --paper: #f4f1ea;
  --ink: #16211d;
  --date: #e4572e; /* 只用一次 */
}
```

写到这里，天已经黑了。店主把门口的灯按灭一盏，说：慢一点，明天还开。
""")
LINKS = [("https://skillbay.dev/skills", "网页"), ("https://www.are.na/about", "网页"), ("https://type.today/en/journal", "网页")]


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read()


def posters():
    ink, paper, red, blue, yellow = "#16211d", "#f4f1ea", "#e4572e", "#2742c9", "#f2b632"
    ring = "".join(f'<circle cx="300" cy="330" r="{30 + i * 26}" fill="none" stroke="{blue}" stroke-width="{9 - i * .7:.1f}"/>' for i in range(9))
    bars = "".join(f'<rect x="{40 + i * 44}" y="{120 + 210 * abs(math.sin(i * .7)):.0f}" width="26" height="{420 - 210 * abs(math.sin(i * .7)):.0f}" fill="{[ink, red, blue, yellow][i % 4]}"/>' for i in range(12))
    tiles = "".join(f'<path d="M{(i % 6) * 100} {(i // 6) * 100}h100a100 100 0 0 1-100 100z" fill="{[red, yellow, blue, ink][(i * 7 + i // 6) % 4]}"/>' for i in range(48))
    t = 'font-family="Helvetica Neue,Helvetica,Arial,sans-serif" font-weight="700"'
    wrap = lambda body, bg=paper, w=600, h=800: f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}"><rect width="{w}" height="{h}" fill="{bg}"/>{body}</svg>'
    return {
        "回声": wrap(ring + f'<text x="40" y="700" font-size="92" letter-spacing="-4" fill="{ink}" {t}>Echo</text><text x="42" y="742" font-size="20" fill="{ink}" {t}>12 — 28 Sep</text>'),
        "节拍": wrap(bars + f'<text x="40" y="90" font-size="60" letter-spacing="-2" fill="{ink}" {t}>Beat 118</text>'),
        "拼花": wrap(tiles, w=600, h=800),
        "日出": wrap(f'<circle cx="450" cy="230" r="150" fill="{red}"/><path d="M0 330q225-90 450 0t450 0v170H0z" fill="{blue}"/><path d="M0 400q225-70 450 0t450 0v100H0z" fill="{ink}"/>', yellow, 900, 500),
    }


def tone(path, notes, seconds):
    rate = 22050
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        n = int(rate * seconds); step = seconds / len(notes); out = bytearray()
        for i in range(n):
            t = i / rate; k = min(int(t / step), len(notes) - 1); local = t - k * step
            env = math.exp(-2.2 * local) * min(1, local * 60)
            v = sum(math.sin(2 * math.pi * notes[k] * m * t) / m for m in (1, 2, 3)) * env * .3
            out += struct.pack("<h", int(max(-1, min(1, v)) * 30000))
        w.writeframes(bytes(out))


def glb(path):
    """A torus knot, so there is something to turn."""
    pts, idx, a, b = [], [], 160, 14
    for i in range(a):
        def c(u):
            r = 1 + .42 * math.cos(3 * u); return (r * math.cos(2 * u), r * math.sin(2 * u), .42 * math.sin(3 * u))
        u = 2 * math.pi * i / a; p, q = c(u), c(u + .01)
        d = [q[k] - p[k] for k in range(3)]; l = math.sqrt(sum(x * x for x in d)); d = [x / l for x in d]
        n = [d[1] * 1 - d[2] * 0, d[2] * 0 - d[0] * 1, 0]; l = math.sqrt(sum(x * x for x in n)) or 1; n = [x / l for x in n]
        m = [d[1] * n[2] - d[2] * n[1], d[2] * n[0] - d[0] * n[2], d[0] * n[1] - d[1] * n[0]]
        for j in range(b):
            v = 2 * math.pi * j / b
            pts.append([p[k] + .17 * (math.cos(v) * n[k] + math.sin(v) * m[k]) for k in range(3)])
            x, y = (i + 1) % a, (j + 1) % b
            idx += [i * b + j, x * b + j, x * b + y, i * b + j, x * b + y, i * b + y]
    vb = b"".join(struct.pack("<3f", *p) for p in pts); ib = b"".join(struct.pack("<H", k) for k in idx)
    ib += b"\0" * (-len(ib) % 4); blob = vb + ib
    lo = [min(p[k] for p in pts) for k in range(3)]; hi = [max(p[k] for p in pts) for k in range(3)]
    doc = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
           "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [.16, .26, .79, 1], "metallicFactor": .1, "roughnessFactor": .4}}],
           "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1, "material": 0}]}],
           "buffers": [{"byteLength": len(blob)}], "bufferViews": [{"buffer": 0, "byteLength": len(vb)}, {"buffer": 0, "byteOffset": len(vb), "byteLength": len(ib)}],
           "accessors": [{"bufferView": 0, "componentType": 5126, "count": len(pts), "type": "VEC3", "min": lo, "max": hi},
                         {"bufferView": 1, "componentType": 5123, "count": len(idx), "type": "SCALAR"}]}
    js = json.dumps(doc).encode(); js += b" " * (-len(js) % 4)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(blob)) + struct.pack("<I4s", len(js), b"JSON") + js + struct.pack("<I4s", len(blob), b"BIN\0") + blob)


def office(path, parts):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for name, body in parts.items():
            z.writestr(name, body)


def docx(path, title, paras):
    w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    body = f'<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>{title}</w:t></w:r></w:p>' + "".join(f"<w:p><w:r><w:t>{p}</w:t></w:r></w:p>" for p in paras)
    office(path, {"[Content_Types].xml": '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
                  "_rels/.rels": '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
                  "word/document.xml": f'<?xml version="1.0"?><w:document xmlns:w="{w}"><w:body>{body}</w:body></w:document>'})


def pdf(path, title, lines):
    text = "BT /F1 30 Tf 60 720 Td (" + title + ") Tj /F1 13 Tf 0 -44 Td 20 TL " + " ".join(f"({l}) Tj T*" for l in lines) + " ET 0.89 0.34 0.18 rg 60 300 220 220 re f 0.15 0.26 0.79 rg 300 300 220 220 re f"
    objs = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
            f"<</Length {len(text)}>>stream\n{text}\nendstream", "<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>"]
    out, at = "%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        at.append(len(out)); out += f"{i} 0 obj{o}endobj\n"
    x = len(out); out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n" + "".join(f"{a:010d} 00000 n \n" for a in at) + f"trailer<</Size {len(objs) + 1}/Root 1 0 R>>\nstartxref\n{x}\n%%EOF"
    path.write_bytes(out.encode("latin-1"))


def film(src, dst, seconds, zoom):
    if not shutil.which("ffmpeg"):
        return False
    z = f"zoompan=z='{zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={seconds * 24}:s=960x540:fps=24"
    return subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf", "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080," + z, "-t", str(seconds), "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(dst)]).returncode == 0


def make(out, pictures, fonts):
    out.mkdir(parents=True, exist_ok=True)
    items = []

    def add(name, title, folder, tags):
        items.append({"file": name, "title": title, "folder": folder, "tags": tags})

    if pictures:
        def one(entry):
            num, (title, folder, tags) = entry
            p = out / f"met-{num}.jpg"
            if not p.exists():
                info = json.loads(fetch(f"https://collectionapi.metmuseum.org/public/collection/v1/objects/{num}"))
                if not info.get("isPublicDomain"):
                    return None
                p.write_bytes(fetch(info["primaryImageSmall"]))
            return p.name, title, folder, tags
        with cf.ThreadPoolExecutor(6) as ex:
            for got in ex.map(lambda e: guarded(one, e), MET.items()):
                if got:
                    add(*got)
    for name, svg in posters().items():
        (out / f"{name}.svg").write_text(svg, encoding="utf-8"); add(f"{name}.svg", name, "海报", "海报,几何")
    for title, folder, tag, body in NOTES:
        (out / f"{title}.md").write_text(f"# {title}\n\n{body}\n", encoding="utf-8"); add(f"{title}.md", title, folder, tag)
    tone(out / "low-studies.wav", [110, 164.8, 146.8, 98, 110, 130.8], 12); add("low-studies.wav", "低频练习", "声音", "合成器")
    tone(out / "bells.wav", [523.3, 659.3, 784, 1046.5, 784, 659.3, 587.3, 523.3], 8); add("bells.wav", "铃", "声音", "合成器,明亮")
    docx(out / "第二次访谈纪要.docx", "第二次访谈纪要", ["受访者开这家店已经十一年。", "“我每天只上架三本新书，多了就没人看了。”", "晚上来的多半是附近下班的人，坐下看二十分钟就走。"]); add("第二次访谈纪要.docx", "第二次访谈纪要", "文字", "调研")
    (out / "棚拍预算.csv").write_text("项目,数量,单价,小计\n场地,1,2400,2400\n灯光,3,380,1140\n背景纸,4,95,380\n模特,2,1800,3600\n餐费,8,45,360\n", encoding="utf-8"); add("棚拍预算.csv", "棚拍预算", "文字", "预算")
    pdf(out / "grid-notes.pdf", "Grid notes", ["Twelve columns are a promise, not a rule.", "Break one line per page, on purpose.", "Margins first, type second."]); add("grid-notes.pdf", "网格笔记", "文字", "排版")
    glb(out / "knot.glb"); add("knot.glb", "绳结", "模型", "3d,蓝色")
    first = next((i for i in items if i["file"].startswith("met-282040")), None) or next((i for i in items if i["file"].endswith(".jpg")), None)
    if first and film(out / first["file"], out / "north.mp4", 11, "min(1+0.0009*on,1.25)"):
        add("north.mp4", "北行片段", "视频", "风景")
    second = next((i for i in items if i["file"] == "met-186072.jpg"), None)
    if second and film(out / second["file"], out / "bottle.mp4", 5, "1.3-0.0018*on"):
        add("bottle.mp4", "瓶子转光", "视频", "玻璃")
    if fonts:
        for f in ("Didot.ttc", "Futura.ttc", "Rockwell.ttc", "Baskerville.ttc"):
            src = pathlib.Path("/System/Library/Fonts/Supplemental") / f
            if src.exists():
                shutil.copy(src, out / f); add(f, src.stem, "字体", "字体")
    (out / "items.json").write_text(json.dumps({"items": items, "links": LINKS}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(items)} files, {len(LINKS)} links in {out}")


def guarded(fn, arg):
    try:
        return fn(arg)
    except Exception as e:  # one missing picture is no reason to stop
        print(f"left out {arg[0]}: {e}", file=sys.stderr)
        return None


def send(src, url, token):
    def call(method, path, body=None, headers=None):
        req = urllib.request.Request(url + path, data=body, method=method, headers={"Authorization": f"Bearer {token}", **(headers or {})})
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    as_json = lambda v: (json.dumps(v).encode(), {"Content-Type": "application/json"})
    data = json.loads((src / "items.json").read_text(encoding="utf-8"))
    folders = {}
    for name in dict.fromkeys([i["folder"] for i in data["items"]] + [f for _, f in data["links"]]):
        folders[name] = call("POST", "/api/v1/vault/collections", *as_json({"name": name, "kind": "folder"}))["id"]
    # In the order a person would have collected them: kinds mixed, not one block of pictures.
    order = sorted(range(len(data["items"])), key=lambda i: (i * 7919) % len(data["items"]))
    ids = {}
    for n, i in enumerate(order):
        it = data["items"][i]; b = uuid.uuid4().hex; buf = io.BytesIO()
        fields = {"title": it["title"], "tags": it["tags"], **({"collection_id": folders[it["folder"]]} if n % 3 else {}), **({"rating": str(3 + n % 3)} if n % 4 == 0 else {})}
        for k, v in fields.items():
            buf.write(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
        buf.write(f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{it["file"]}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode() + (src / it["file"]).read_bytes() + f"\r\n--{b}--\r\n".encode())
        ids[it["title"]] = call("POST", "/api/v1/vault/assets:ingest", buf.getvalue(), {"Content-Type": f"multipart/form-data; boundary={b}"})["asset"]["id"]
    for link, folder in data["links"]:
        guarded(lambda l: call("POST", "/api/v1/capture/url", *as_json({"url": l[0], "collection_id": folders[folder]})), (link,))
    write(call, as_json, ids)
    print(f"sent {len(order)} files, {len(data['links'])} links and a document")


def write(call, as_json, ids):
    title, summary, text = DOCUMENT
    for name, asset in ids.items():
        text = text.replace("{" + name + "}", asset)
    text = "\n".join(line for line in text.split("\n") if "weft://asset/{" not in line)  # a picture that was left out
    call("POST", "/api/v1/projects", *as_json({"title": title, "summary": summary, "stage": "building", "markdown_doc": text, "tags": ["书店", "调研"], **({"cover_asset_id": ids["青花大碗"]} if "青花大碗" in ids else {})}))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    m = sub.add_parser("make"); m.add_argument("dir", type=pathlib.Path); m.add_argument("--pictures", action="store_true"); m.add_argument("--system-fonts", action="store_true")
    s = sub.add_parser("send"); s.add_argument("dir", type=pathlib.Path); s.add_argument("--url", required=True); s.add_argument("--token-file", type=pathlib.Path, required=True)
    a = ap.parse_args()
    if a.cmd == "make":
        make(a.dir, a.pictures, a.system_fonts)
    else:
        send(a.dir, a.url.rstrip("/"), a.token_file.read_text().strip())
