# Looking at Studio with real pages

These scripts put a daemon with sample data in front of you and check what cannot be seen in unit tests: contrast, sizes, things that lie over the Agent, and the keyboard. Use a data folder of its own. Never point them at your own library.

You need [agent-browser](https://github.com/vercel-labs/agent-browser), Python 3 and `ffmpeg` (for the sample sound and video).

```sh
work=$(mktemp -d)                      # everything below lives here
python3 -I -c 'import secrets; print(secrets.token_hex(24))' > "$work/token"

bash scripts/stage-ui.sh && CGO_ENABLED=0 go build -o "$work/weft" ./cmd/weft
python3 -I scripts/studio-accept/fake_model.py --port 18997 &
WEFT_DATA="$work/data" WEFT_API_TOKEN=$(cat "$work/token") "$work/weft" up --addr 127.0.0.1:18999 --no-browser --dev-reusable-token &

python3 -I scripts/studio-accept/demo_library.py make "$work/samples" --pictures
python3 -I scripts/studio-accept/demo_library.py send "$work/samples" --url http://127.0.0.1:18999 --token-file "$work/token"
bash scripts/studio-accept/accept.sh http://127.0.0.1:18999 "$work/token" "$work/pictures"
```

| File | What it does |
| --- | --- |
| `accept.sh` | Opens pages in all five themes at 1440 and 390 pixels, runs the checks, keeps a picture of each. Prints one line for everything that is wrong and ends with 1 when there was something. Thirteen pages take about a minute. |
| `page-checks.js` | The checks. Evaluate the file in a page, then call `weftCheck.page()`, `.contrast()`, `.layer()` or `.focus()`. `weftCheck.layer({ covered: true })` checks the opposite: that a dialog covers the Agent completely. |
| `findings.py` | Turns the answers into lines for people. |
| `demo_library.py` | Makes sample files of every kind and sends them to a daemon. `--pictures` downloads public-domain pictures from The Met; nothing of that is meant to be committed. |
| `fake_model.py` | A model that answers from a script, so that conversations and link research can be looked at without spending anybody's quota. Add it under AI as a provider of the kind `anthropic`. |

A picture that passes the checks can still look wrong. Look at the pictures too.
