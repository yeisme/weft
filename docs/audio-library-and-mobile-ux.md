# 音频库与移动端体验指南

本指南面向用 Weft `/music` 听歌、整理歌词和歌单的创作者，也面向要让手机通过局域网或 Headless 服务器访问 Studio 的 operator。音频解析全部在本机以纯 Go 完成，不依赖 ffmpeg，也不会上传文件。

## 支持的格式

导入音频时，Weft 按文件头（兼顾扩展名和 MIME）识别格式，并把元数据写入 `audio_tracks`。

| 格式 | 读取的内容 | 48 点波形 |
| --- | --- | --- |
| WAV | 采样率、位深、声道、精确时长、`LIST INFO` 标签 | 直接按 PCM 振幅取样 |
| FLAC | `STREAMINFO`、Vorbis Comment、内嵌封面 | 音频负载的能量包络 |
| MP3 | ID3v2 标签、MPEG 帧码率、时长、内嵌封面 | 能量包络 |
| M4A | AAC 或 ALAC、`ilst` 标签、时长、内嵌封面 | 能量包络 |
| OGG | Vorbis 或 Opus、comment header | 能量包络 |

所有格式统一整理为编码（`pcm`、`flac`、`mp3`、`aac`、`alac`、`vorbis`、`opus`）、采样率、位深、码率、声道、时长、标题、艺术家、专辑、专辑艺术家、曲目号、碟号、流派和年份。内嵌封面会生成缩略图，并取一个克制的强调色，用来给专辑页和播放器着色。波形固定为 48 个点，数值在 `0.08–1`。无法解码的可选标签不会阻断导入，曲目照常播放，缺失字段留空。M17 之前导入的音频会以默认元数据出现在音乐库里。

## HI-RES 判定

满足下面任意一条，曲目就带 `is_hires=true`。`/music` 会显示 Hi-Res 标识，也可以用「仅 Hi-Res」筛选。

| 条件 | 例子 |
| --- | --- |
| 采样率 ≥ 48 kHz | 48 kHz WAV |
| 位深 ≥ 24-bit | 44.1 kHz / 24-bit WAV |
| 编码为 FLAC | 任意规格的 FLAC |

44.1 kHz / 16-bit 的 WAV 和 MP3 不会被标记。判定只看技术参数，不评价母带质量，所以 48 kHz 的有损文件也会被标记，请以来源为准。`GET /api/v1/audio/library` 的 `hires_count` 是被标记曲目的数量。

## 同步歌词（`.lrc`）

歌词以 LRC 文本保存在曲目的 `lyrics_lrc` 字段，原样存取，不会被改写。

```text
[00:00.00] 夜色渐深 / Night falls
[00:04.00] 纸与磁带 / Paper and tape
[01:02.50][02:10.00] 副歌可以共用一行
```

- 时间戳是 `[分:秒.小数]`。分钟 1 到 2 位，秒 2 位，小数 1 到 3 位且可以省略。
- 一行可以带多个时间戳，歌词会在每个时间点各出现一次。
- 用 ` / `（空格、斜杠、空格）分开主歌词和副歌词，例如中英对照。副歌词显示在主歌词下方。
- 播放时，当前行加粗清晰，相邻行变淡，远处的行轻微模糊。点击任意一行会立即跳到该时间。
- 完全没有时间戳的歌词仍会显示，但不能点击跳转。

歌词有两个来源。一是文件内嵌的标签：MP3 的 ID3 `USLT`，M4A 的 `©lyr`，FLAC 和 OGG 的 Vorbis `LYRICS` 或 `UNSYNCEDLYRICS`。二是自己写：在大播放器右上角点笔（**编辑歌词 / 笔记**），在「歌词」里粘贴或输入。「插入时间戳」把现在放到的时间写到光标那一行的行首；正在放别的歌时不能用。保存（`⌘↵`）后立即生效，也能撤销；没保存就关掉会先问一句。「笔记」只保存在本机浏览器。浏览器拒绝写入时，编辑器会保留输入并提示保存失败。

重新分析音频不会覆盖已经保存的歌词。Weft 目前不会自动配对音频同目录的同名 `.lrc` 文件，请把 LRC 文本粘贴到编辑框。

### 找词和歌词海报

点同步歌词旁的放大镜找字，再点找到的一行就能跳过去。点图片按钮，选一到四行，然后点「做成海报」。可以选「带封面」或「只要歌词」，再挑「暖白纸」或「暗房黑纸」。字号随内容调整。封面无法载入时会说明原因，并保留文字。

「复制图片」把预览中的排版和纸色一起写入剪贴板。复制、下载、存进素材库用的都是 1080 × 1350 PNG。浏览器不支持复制图片或拒绝访问时，可以直接下载，选中的歌词还在。存进素材库会加上 `lyric-poster` 标签。Esc 先关海报，再退出查找或挑选，最后收起播放器。

## 播放器：A-B 循环与 MediaSession

放一首歌，页面底部就出现迷你播放器；点它展开成大播放器，里面有「播放器 / 黑胶 / 歌词 / 播放队列」四个视图。歌曲的 `⋯` 菜单里有「下一首播放」「加入队列」「加入歌单」「引用到文档」「让 Agent 用它配乐」和「在素材库里看」。

| 控制 | 行为 |
| --- | --- |
| 循环模式 | 关闭循环、列表循环（默认）、单曲循环 |
| 播放速度 | 0.75×、1×、1.25×、1.5×、2× |
| 上一首 | 播放超过 3 秒时先回到曲首，否则切到上一首 |
| 音量 | 记在浏览器本地，默认 85% |

音量不是只存在于配置里：桌面端的迷你播放器与「正在播放」面板、手机端的播放 Sheet 都有可见的音量控件，支持方向键调节与静音切换，手机上热区不小于 44px。

**页面**：`/music` 打开就是歌曲列表，侧栏是歌曲、专辑、艺人和歌单。专辑和艺人是一面封面墙，点开是封面和曲目。大播放器左边是封面，右边是进度和音量。点开显示倍速、音色和 A–B 的那一行，就可以调整这三项。收起后仍能看到当前的设置。进度条可用键盘操作（左右方向键 ±5 秒，Shift ±15 秒，Home/End 跳到首尾）。没有音乐时说明怎么放进来。

**频谱**只在桌面端、且用户有过一次交互之后才接入 Web Audio 分析器。手机端直接用已存的 `waveform_peaks` 渲染，不把 `<audio>` 接入 Web Audio，避免 iOS 后台或锁屏时被静音。

**曲目行**会显示接口已返回但以前未使用的信息：播放次数、本地化的上次播放时间、流派、发行年份、编码与码率。Hi-Res 标记使用主题令牌着色。

**循环一段**：听到想重复的地方点「从这里」，再点「到这里」，这一段就反复放，点 × 停下。终点要比起点晚至少 0.5 秒，否则会从现在的位置重新开始选。进度条会标出这一段，换一首歌会自动清除。

**MediaSession** 让锁屏、通知中心和耳机按键直接控制播放。播放时会提供标题、艺术家、专辑和封面，并响应播放、暂停、停止、上一首、下一首、拖动进度，以及快退和快进（默认 10 秒）。锁屏上的进度大约每 5 秒刷新一次。浏览器不支持 MediaSession 时，播放不受影响。

播放统计通过 `POST /api/v1/audio/tracks/{asset_id}:play` 上报。第一帧声音计一次播放，之后位置变化超过 15 秒才再上报，暂停或切歌时保存位置到 `last_position_ms`。统计接口不可用也不会影响播放。

## 歌单

在「歌单」分区点「新建歌单」，填写名称，搜索并添加歌曲，拖动排序（也可用「上移」「下移」），再点「保存歌单」。删除歌单只删除歌单本身，曲目仍留在音乐库。新建、编辑、删除和加入歌单都会进入撤销历史。

## `weft music` 命令行

三个子命令都是只读视图。`--no-daemon` 直接以只读方式打开本地 vault，不需要 daemon 在运行；不加时优先连接正在运行的 daemon。

```sh
weft music ls --no-daemon --json
weft music playlists --no-daemon --json
weft music lyrics <asset_id> --no-daemon --json
```

| 命令 | `--json` 输出 | 不加 `--json` |
| --- | --- | --- |
| `ls` | 与 `GET /api/v1/audio/library` 相同的完整 JSON | 每行 `asset_id`、标题、艺术家、专辑，Hi-Res 曲目带 `[Hi-Res]` |
| `playlists` | `{"items": [...]}` | 每行歌单 ID、名称和曲目数 |
| `lyrics <asset_id>` | `{"asset_id", "title", "lyrics_lrc"}` | 直接打印 LRC 文本 |

用 `ls --json` 检查 `codec`、`sample_rate`、`bit_depth` 和 `is_hires`，可以快速判断某首曲目为什么有或没有 Hi-Res 标识。找不到曲目时 `lyrics` 以非零退出码结束。

## API 速查

所有请求都带 `X-Weft-Token`。本机 daemon 的端点在 `${WEFT_DATA}/run/weftd.json` 的 `endpoint` 字段，令牌在 `${WEFT_DATA}/run/token`。音乐库和歌单的响应不包含凭据或本机路径。

| 请求 | 说明 |
| --- | --- |
| `GET /api/v1/audio/library` | 返回 `tracks`、`albums`、`artists`、`playlists`、`synced_devices` 和 `hires_count` |
| `PATCH /api/v1/audio/tracks/{asset_id}` | 修改标题、艺术家、专辑、封面、强调色或 `lyrics_lrc`，返回保存后的曲目 |
| `POST /api/v1/audio/tracks/{asset_id}:play` | 上报 `position_ms` 和 `increment_play` |
| `POST /api/v1/audio/playlists` | 新建歌单，返回 `201` |
| `PUT /api/v1/audio/playlists/{id}/items` | 用 `{"track_ids":[...]}` 原子替换歌单顺序 |
| `DELETE /api/v1/audio/playlists/{id}` | 删除歌单，返回 `200` |

每首曲目带有 `audio_url`，形如 `/api/v1/vault/assets/{id}/content?variant=original`。它支持字节范围，合法的 `Range` 请求返回 `206 Partial Content`，拖动进度条和手机流式播放都依赖这一点。

```sh
curl -s -o /dev/null -w '%{http_code}\n' \
  -H "X-Weft-Token: $(cat "${WEFT_DATA}/run/token")" \
  -H 'Range: bytes=0-63' \
  "<endpoint>/api/v1/vault/assets/<asset_id>/content?variant=original"
```

预期输出 `206`。

## 手机：添加到主屏幕

视口窄于 `768px` 时，Studio 切换为手机布局：紧凑顶栏、底部导航、全宽卡片，抽屉变成底部面板，并避开刘海和手势区。迷你播放器停在底部导航上方，始终低于弹窗和提示。`768px` 及以上保持桌面布局不变。

1. 用手机浏览器打开 Studio 的地址（见下一节）。
2. iOS Safari：点分享按钮，选「添加到主屏幕」。Android Chrome：打开菜单，选「添加到主屏幕」或「安装应用」。
3. 从主屏幕图标启动，应用以独立窗口打开，起始页是 `/music`。

Studio 提供 Web App Manifest（`standalone`，起始页 `/music`）和 iOS 主屏幕元数据，但不注册 service worker，也不缓存 API 和媒体。手机必须连得上 Weft 服务器才能显示音乐库，离线时会看到正常的连接错误，不会出现过期的播放状态。Chrome 的「安装应用」要求 HTTPS，纯 HTTP 的局域网地址只能创建快捷方式。

## 局域网与 Headless 听歌

桌面端默认只监听本机回环地址。让手机听歌，推荐把 Headless 服务器当作音乐中枢：桌面端用嵌入式后端工作，再在 **设置 → 设备与同步** 里与中枢配对，音频的 blob 按 SHA-256 同步过去，手机直接访问中枢。同一个 vault 目录同一时间只运行一个后端，所以不要让桌面端和 Headless 共用同一个数据目录。部署、配对和冲突处理见 [Headless 与同步指南](headless-server-and-sync.md)。

在可信局域网里，用服务器的局域网地址启动（下面的地址仅为示例）：

```sh
weft serve --headless --bind 0.0.0.0:18990 --public-url http://192.168.1.20:18990
```

用 Docker Compose 时设置同样的两个变量：

```sh
WEFT_PUBLISH_IP=192.168.1.20 \
WEFT_PUBLIC_URL=http://192.168.1.20:18990 \
docker compose -f deploy/docker/docker-compose.headless.yml up --build -d
```

手机地址栏里的地址必须与 `--public-url` 完全一致，包括协议、主机和端口，否则服务端会返回 `FORBIDDEN_ORIGIN`。建议给服务器分配固定的局域网地址，并放行 TCP 18990。

Headless 服务器开启了鉴权。手机第一次打开 Studio 时会弹出「解锁 Weft 写入会话」，在输入框粘贴服务器上的访问令牌并点「解锁会话」即可。不解锁也能看到页面，但修改歌词、歌单等写操作会被拒绝。令牌在服务器的 `${WEFT_DATA}/run/token`，Compose 部署用 `docker compose -f deploy/docker/docker-compose.headless.yml exec -T weft cat /data/run/token` 读取。令牌等同于密码，不要写进截图、书签或聊天记录。要在公网使用，请把服务放到带访问控制的 TLS 反向代理后面，并保留长连接 SSE。

## 排障

1. 播放没有声音：先请求 `GET /api/v1/audio/library` 确认返回 `200`，再用上面的 `curl` 确认 `audio_url` 返回 `206`。
2. 没有 Hi-Res 标识：运行 `weft music ls --no-daemon --json`，对照采样率、位深和编码。
3. 歌词不滚动：检查每行是否有 `[mm:ss.xx]` 时间戳。没有时间戳的歌词只会静态显示。
4. 手机打不开：检查 `--bind` 是否是 `0.0.0.0:18990`，`--public-url` 是否与地址栏一致，防火墙是否放行 TCP 18990。
5. 锁屏没有控制按钮：需要先在页面里点一次播放，且浏览器要支持 MediaSession。

更多背景见 [Markdown 与撤销历史指南](markdown-and-undo-history.md) 和 [M17 规格](../openspec/specs/audio-mobile-markdown-undo/spec.md)。
