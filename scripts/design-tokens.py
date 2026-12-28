#!/usr/bin/env python3
"""Print the colour tables of docs/visual-design-system.md from the style sheet, so that nobody copies a colour by hand.

    python3 -I scripts/design-tokens.py            the two tables
    python3 -I scripts/design-tokens.py --write    puts them into the document, between its marks

The gates themselves are in studio/src/design/themeContrast.test.ts.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
THEMES = ["light", "dark", "sage", "sand", "midnight"]
CSS = (ROOT / "studio/src/styles/paperTokens.css").read_text()
SWATCHES = re.findall(r"hex: '(#[0-9a-f]{6})'", (ROOT / "studio/src/design/swatches.ts").read_text())
DOC = ROOT / "docs/visual-design-system.md"
LEFT_OUT = ("--specular-top", "--shadow-")  # the same in every theme, described in words


def tokens(theme):
    body = CSS[CSS.index(f'[data-theme="{theme}"] {{'):]
    return dict(re.findall(r"(--[a-z0-9-]+):\s*([^;]+);", body[: body.index("}")]))


T = {name: tokens(name) for name in THEMES}


def rgba(value):
    if value.startswith("#"):
        return [int(value[i:i + 2], 16) / 255 for i in (1, 3, 5)] + [1]
    r, g, b, a = [float(n) for n in re.findall(r"[\d.]+", value)]
    return [r / 255, g / 255, b / 255, a]


def over(top, ground):
    return [c * top[3] + g * (1 - top[3]) for c, g in zip(top[:3], ground)] + [1]


def lum(c):
    lin = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c[:3]]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def ratio(a, b):
    hi, lo = sorted((lum(a), lum(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def least(theme, inks, grounds):
    t = T[theme]
    return min(ratio(rgba(t[i]), rgba(t[g])) for i in inks for g in grounds)


PAGE = ["--bg-canvas", "--bg-surface", "--bg-elevated"]
WORDS = PAGE + ["--bg-rail", "--bg-tile"]
CHARTS = [f"--chart-{n}" for n in range(1, 6)]


def matrix():
    rows = [(f"`{ink}` 在页面、侧栏、文字底块、浮层上（最差）", lambda n, i=ink: least(n, [i], WORDS), "≥ 4.5") for ink in ("--ink", "--ink-2", "--ink-3")]
    rows += [(f"`{name}-fg` / `{name}`", lambda n, k=name: least(n, [f"{k}-fg"], [k]), "≥ 4.5") for name in ("--accent", "--signal")]
    rows += [(f"`{name}` 作文字（最差）", lambda n, k=name: least(n, [k], PAGE), "≥ 4.5") for name in ("--signal", "--star", "--ok", "--danger")]
    rows += [(f"`{name}` 作文字，落在自己的浅底上（最差）", lambda n, k=name: min(ratio(rgba(T[n][k]), over(rgba(T[n][f"{k}-bg"]), rgba(T[n][g])[:3])) for g in PAGE[1:]), "≥ 4.5") for name in ("--signal", "--star", "--ok", "--danger")]
    rows += [("`--focus-ring`、`--line-control`（最差）", lambda n: least(n, ["--focus-ring", "--line-control"], PAGE), "≥ 3.0"),
             ("`--chart-1..5`（最差）", lambda n: least(n, CHARTS, PAGE), "≥ 3.0"),
             ("12 枚身份色（最差）", lambda n: min(ratio(rgba(s), rgba(T[n][g])) for s in SWATCHES for g in PAGE), "≥ 3.0"),
             ("三级墨色在 `--bg-glass-strong` 上，底下是纯黑或纯白（最差）",
              lambda n: min(ratio(rgba(T[n][i]), over(rgba(T[n]["--bg-glass-strong"]), under)) for i in ("--ink", "--ink-2", "--ink-3") for under in ([0, 0, 0], [1, 1, 1])), "≥ 4.5")]
    out = ["| 前景 / 背景 | " + " | ".join(THEMES) + " | 门槛 |", "|---|" + "---:|" * len(THEMES) + "---|"]
    for label, value, gate in rows:
        found = [value(n) for n in THEMES]
        assert min(found) >= float(gate[2:]), (label, found)
        out.append(f"| {label} | " + " | ".join(f"{int(v * 100) / 100:.2f}" for v in found) + f" | {gate} |")
    return "\n".join(out)


def table():
    names = [k for k in T["light"] if not k.startswith(LEFT_OUT) and not T["light"][k].startswith("var(")]
    out = ["| Token | " + " | ".join(f"`{n}`" for n in THEMES) + " |", "|" + "---|" * (len(THEMES) + 1)]
    out += [f"| `{k}` | " + " | ".join(f"`{T[n].get(k, '—')}`" for n in THEMES) + " |" for k in names]
    return "\n".join(out)


def main():
    parts = {"tokens": table(), "contrast": matrix()}
    if "--write" not in sys.argv[1:]:
        print("\n\n".join(parts.values()))
        return
    text = DOC.read_text()
    for name, body in parts.items():
        start, end = f"<!-- {name}: scripts/design-tokens.py -->", f"<!-- /{name} -->"
        head, rest = text.split(start, 1)
        text = head + start + "\n\n" + body + "\n\n" + end + rest.split(end, 1)[1]
    DOC.write_text(text)


if __name__ == "__main__":
    main()
