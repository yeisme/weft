"""Reads what page-checks.js answered from stdin and prints one line for everything that is wrong."""
import json, sys

theme, width, path = sys.argv[1:4]
where = f"{path}  {width}  {theme}"
raw = sys.stdin.read().strip()
try:
    got = json.loads(raw)
    got = json.loads(got) if isinstance(got, str) else got
except ValueError:
    print(f"{where}  could not be checked: {raw[:120]}")
    sys.exit()

page, contrast, layer = got["page"], got["contrast"], got["layer"]
if page["sideways"] > 0:
    print(f"{where}  scrolls sideways by {page['sideways']} px")
for key, words in [("beyond", "lies outside of the window"), ("nameless", "has no name"), ("small", "is too small for a finger"), ("cut", "is cut off")]:
    for item in page[key]:
        print(f"{where}  {words}: {item}")
for what, text in contrast["faint"].items():
    print(f"{where}  too faint: {what} “{text}”")
if layer.get("foreign"):
    print(f"{where}  lies over the Agent: {layer['foreign']}")
