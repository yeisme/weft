#!/usr/bin/env python3
"""A model that answers from a script, for looking at Weft without spending anybody's quota.

It speaks the Messages API that Weft's built-in Agent uses: streamed text, tool calls and usage. The answer is chosen by a
word in the question, so the same question always gives the same conversation. It also answers what a link research asks,
from the pages Weft read: it opens the first links it is shown until four pages were read, then writes the report.

    python3 -I scripts/studio-accept/fake_model.py --port 18997 --pace 0.03

Then add a provider of the kind `anthropic` with the address http://127.0.0.1:18997/v1 and any key.
"""
import argparse
import json
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

POSTERS = """这几张海报的配色其实是一个办法：**一块大面积的暖底，加一个很小的冷色**，字只用黑或白。

1. **暖底占七成以上。** 米黄、砖红、赭石轮流做底，远看只有一个颜色，所以在街上站得住。
2. **冷色只出现一次。** 蓝或绿都压在主体身上，眼睛会先落在那里。
3. **字不另外上色。** 标题要么黑要么留白，从不用第三种颜色，读起来不打架。

```weft-ui
{"type":"chart","title":"底色占画面的比例","unit":"%","items":[{"label":"歌剧季","value":78},{"label":"自行车","value":71},{"label":"冬季展","value":66}]}
```

如果你要照着做一张，先定底色，再决定那一处冷色放在哪，别的都别动。要我按这个办法给你出三组色板吗？"""

GROUPS = """我把最近收的 46 件看了一遍，分成四组比较顺手：

| 组 | 有多少 | 靠什么认出来 |
|---|---|---|
| 纹样与织物 | 14 | 重复的单元，能直接做底纹 |
| 器物 | 11 | 单件，浅灰底，边缘干净 |
| 版画与海报 | 9 | 大色块，字和图在一起 |
| 自然与照片 | 12 | 有景深，适合做首图 |

还有 3 个链接没放进去：它们讲的是字体和网站，和这四组都不搭，我建议单放一个「参考网站」。"""

SHORT = "可以。你把想看的素材选上，或者用 @ 指给我，我从那里开始。"


def script(question: str, tools: bool, seen_tool: bool):
    """Which blocks to answer with: text, or a tool call that needs a second round."""
    if "海报" in question or "poster" in question.lower():
        if tools and not seen_tool:
            return [("text", "先看看你库里的海报。"), ("tool", "weft_search", {"query": "海报"})]
        return [("text", POSTERS)]
    if "归纳" in question or "分组" in question or "group" in question.lower():
        if tools and not seen_tool:
            return [("tool", "weft_workspace_snapshot", {}), ("tool", "weft_search", {"query": "纹样"})]
        return [("text", GROUPS)]
    return [("text", SHORT)]


def lines_after(prompt: str, *headings: str):
    """The `a | b | c` lines of one section of a research prompt."""
    for heading in headings:
        if heading in prompt:
            section = prompt.split(heading, 1)[1].split("\n## ", 1)[0]
            return [line.split(" | ") for line in section.splitlines()[1:] if " | " in line]
    return []


def research(prompt: str):
    """One of the three answers of a link research, or None when this is an ordinary question."""
    zh = "对方想知道的" in prompt or "刚写好的报告" in prompt
    said = re.findall(r"(?:以这条为准：|takes priority: )(.*?)[）)]\n", prompt)
    if "\n## 你要决定的" in prompt or "\n## What to decide" in prompt:
        fresh = re.findall(r"^⟦\D*(\d+)", prompt, re.M)
        left = int((re.findall(r"还能读 (\d+) 页|(\d+) more pages in all", prompt) or [("0", "")])[0][0 if zh else 1] or 0)
        links = [cells[0] for cells in lines_after(prompt, "## 可以打开的链接", "## Links you can open") if cells[0].isdigit()]
        done = left <= 8 or not links
        say = (f"按你说的找「{said[-1][:12]}」" if said else "再看看它指向的几页") if zh else (f"Looking for “{said[-1][:24]}”" if said else "Reading what it points to")
        notes = [{"source": int(n), "text": "这一页读到了" if zh else "This page was read"} for n in dict.fromkeys(fresh)]
        return {"say": say, "notes": notes, "open": [] if done else [int(n) for n in links[:2]], "search": [], "enough": done}
    if "写一份给对方看的简短报告" in prompt or "Write a short report for the person" in prompt:
        pages = lines_after(prompt, "## 已经读到的网页", "## Pages read")
        about = (said[-1] if said else pages[0][1] if pages else "")[:28]
        points = [{"text": f"「{cells[1][:40]}」在 {cells[-1]} 上，正文能直接读到。" if zh else f"“{cells[1][:40]}” is on {cells[-1]} and can be read directly.", "sources": [int(cells[0])], "inferred": False} for cells in pages[:5]]
        points.append({"text": "这几页放在一起看，更像一份目录，不是一篇文章。" if zh else "Together these pages are more of an index than an article.", "sources": [int(cells[0]) for cells in pages[:2]], "inferred": True})
        return {"headline": f"脚本写的报告：{about}" if zh else f"A scripted report: {about}", "points": points, "gaps": ["没写什么时候更新"] if zh else ["When it was last updated"], "next": ["挑一页存成笔记"] if zh else ["Keep one page as a note"]}
    if "说说这份报告和素材库里的哪些内容有关" in prompt or "Say which of these the report really has to do with" in prompt:
        items = lines_after(prompt, "## 素材库里可能相关的内容", "## Items in their library")
        return {"related": [{"asset_id": cells[0], "why": "主题接近" if zh else "A similar subject"} for cells in items[:2]], "tags": ["参考"] if zh else ["reference"], "folder": "参考资料" if zh else "References"}
    return None


def asked(messages):
    """The person's last words, and whether a tool has answered since."""
    seen = False
    for message in reversed(messages):
        content = message.get("content")
        if message.get("role") != "user":
            continue
        if isinstance(content, str):
            return content, seen
        if any(part.get("type") == "tool_result" for part in content):
            seen = True
            continue
        return " ".join(part.get("text", "") for part in content), seen
    return "", seen


class Handler(BaseHTTPRequestHandler):
    pace = 0.03
    protocol_version = "HTTP/1.1"

    def log_message(self, *_):
        pass

    def reply(self, body, status=200):
        raw = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        self.reply({"data": [{"id": "scripted-1", "display_name": "Scripted"}, {"id": "scripted-mini", "display_name": "Scripted mini"}]})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        question, seen = asked(body.get("messages", []))
        found = research(question)
        if found:
            time.sleep(self.pace * 60)  # long enough to watch, to add a word and to stop it
        blocks = [("text", json.dumps(found, ensure_ascii=False))] if found else script(question, bool(body.get("tools")), seen)
        if not body.get("stream"):
            text = "\n".join(block[1] for block in blocks if block[0] == "text")
            self.reply({"id": "msg_1", "type": "message", "role": "assistant", "model": body.get("model"), "stop_reason": "end_turn", "content": [{"type": "text", "text": text}], "usage": {"input_tokens": 900, "output_tokens": 300}})
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Connection", "close")
        self.end_headers()
        try:
            self.stream(blocks, body.get("model"))
        except (BrokenPipeError, ConnectionResetError):
            pass
        self.close_connection = True

    def event(self, kind, **data):
        self.wfile.write(f"event: {kind}\ndata: {json.dumps({'type': kind, **data}, ensure_ascii=False)}\n\n".encode())
        self.wfile.flush()

    def stream(self, blocks, model):
        self.event("message_start", message={"id": "msg_1", "type": "message", "role": "assistant", "model": model, "content": [], "usage": {"input_tokens": 900, "output_tokens": 1}})
        time.sleep(self.pace * 20)
        for index, block in enumerate(blocks):
            if block[0] == "text":
                self.event("content_block_start", index=index, content_block={"type": "text", "text": ""})
                text = block[1]
                for at in range(0, len(text), 6):
                    self.event("content_block_delta", index=index, delta={"type": "text_delta", "text": text[at:at + 6]})
                    time.sleep(self.pace)
            else:
                self.event("content_block_start", index=index, content_block={"type": "tool_use", "id": f"toolu_{index}", "name": block[1], "input": {}})
                self.event("content_block_delta", index=index, delta={"type": "input_json_delta", "partial_json": json.dumps(block[2], ensure_ascii=False)})
            self.event("content_block_stop", index=index)
        stop = "tool_use" if blocks[-1][0] == "tool" else "end_turn"
        self.event("message_delta", delta={"stop_reason": stop}, usage={"output_tokens": sum(len(str(block[1])) for block in blocks)})
        self.event("message_stop")


def main():
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument("--port", type=int, default=18997)
    args.add_argument("--pace", type=float, default=0.03, help="seconds between pieces of text")
    opts = args.parse_args()
    Handler.pace = opts.pace
    server = ThreadingHTTPServer(("127.0.0.1", opts.port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f"listening on http://127.0.0.1:{opts.port}/v1", flush=True)
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        server.shutdown()


if __name__ == "__main__":
    main()
