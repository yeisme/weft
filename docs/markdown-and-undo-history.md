# Markdown 写作与撤销历史指南

本指南面向在 Build 里写项目文档的创作者，也面向要恢复误操作、排查历史记录的 operator。写作体验参考 Notion 的块编辑，语法兼容 Obsidian 的常用写法，常见的编辑、删除和覆盖操作都有可恢复的历史。

## Notion 式块编辑

在 Live 模式下点击任意块进入编辑。块编辑有三个入口：斜杠命令、块手柄和选区气泡。

### `/` 斜杠命令

在行首或空块输入 `/`，弹出「插入块」菜单。继续输入可以过滤，中英文关键词都行，例如 `/h2`、`/标题`、`/callout`、`/提示`。`↑` `↓` 选择，`Enter` 插入，`Esc` 关闭。

| 命令 | 关键词示例 | 插入的内容 |
| --- | --- | --- |
| 一级、二级、三级标题 | `/h1`、`/h2`、`/标题` | `# `、`## `、`### ` |
| 待办清单 | `/todo`、`/待办` | `- [ ] ` |
| 说明、提示、注意提示块 | `/callout`、`/tip`、`/警告` | `> [!note]`、`> [!tip]`、`> [!warning]` |
| 折叠块 | `/toggle`、`/折叠` | `> [!note]- `，默认收起，光标停在标题上 |
| 表格 | `/table`、`/表格` | 两列的 Markdown 表格 |
| 代码块 | `/code`、`/代码` | 围栏代码块 |
| 分割线 | `/divider`、`/分割线` | `---` |
| 音频 / 素材引用 | `/audio`、`/音频`、`/素材` | 打开 `@` 选择器，插入素材引用 |

### 块手柄

每个块的左侧有两个控件。`+` 在下方添加新块。`⋮⋮` 既能拖动排序，也能点击打开「块操作」菜单：

- 转换为：正文、一级标题、二级标题、三级标题、待办清单、提示块、引用、代码块。
- 上移、下移、复制一份、删除。

菜单里可以用 `↑` `↓` 选择。移动、添加、转换、复制、删除和切换待办状态都会进入撤销历史，分别记为「移动块」「添加块」「转换块类型」「复制块」「删除块」「切换待办状态」。

### 选区气泡

在块里选中文字，出现浮动工具条：加粗、斜体、行内代码、删除线、高亮、链接，以及「让 Agent 润色」。再次点击同一个格式会取消它。「让 Agent 润色」把选中的文字连同润色提示发到底部 Agent 栏，并提示「已将选中文字发送到 Agent 栏」，不会直接改写文档。

## Obsidian 式语法

| 写法 | 效果 |
| --- | --- |
| `==重点==` | 高亮，渲染为暖琥珀色标记 |
| `[[项目标题]]`、`[[项目标题\|显示文字]]` | 双链，渲染为可点击的标签 |
| `> [!tip] 内容` | 始终展开的提示块 |
| `> [!tip]+ 标题` | 可折叠，默认展开 |
| `> [!warn]- 标题` | 可折叠，默认收起 |
| `:::note`、`:::tip`、`:::warn`、`<details>` | 既有写法，继续可用 |

**高亮**要求两侧的 `==` 紧贴文字，所以正文里的 `a == b == c` 不会被当成高亮。高亮里可以嵌套加粗，例如 `==**要点** 说明==`。

**双链**会按标题、slug 或 ID 查找同名项目，不区分大小写，并忽略 `#小节` 和 `^块` 后缀。找到后点击进入该项目的 Build 页面，悬停预览显示「项目 · 阶段」。找不到同名项目时，悬停提示「暂无同名项目」，点击会用这段文字打开全局搜索。

**提示块**有五种主题样式：note、tip、important、warning 和 caution。`info` 归入 note，`success` 归入 tip，`warn` 归入 warning，`danger` 归入 caution。带 `+` 或 `-`，或者标记行后面还有内容时，标记行剩下的文字是标题。只有单独一行 `> [!tip] 文字` 时，文字是正文。

### 行内音频播放

用 `@` 选择器或「音频 / 素材引用」插入音频素材，写出的是可读的 `@[标题](weft://asset/<id>)`。引用指向音频素材时，文档里会渲染成一条播放条：播放或暂停、可拖动的进度、「打开播放器」和「查看素材」。播放条与全局播放器共用同一个播放状态，在文档里点播放，迷你播放器会接着播。

### 反向链接

项目文档底部的「反向链接」面板可以展开或收起，列出引用本项目的项目、任务、话题和画布，标出关系（提及、双链、共享素材），点击即可跳转。面板数据来自 `GET /api/v1/projects/{id}/backlinks`，返回 `{project_id, items, total}`。

服务端会在其他项目的摘要和文档、任务的标题和描述、话题的摘要和笔记、画布节点的标题和正文里查找。`weft://project/<id>` 记为「提及」，`[[项目标题]]` 记为「双链」，不区分大小写。两个项目链接了同一份素材，则互相记为「共享素材」。项目不会出现在自己的反向链接里。

### 无损保证

可读的 `@[标题](weft://asset/<id>)`、`weft://task/<id>`、`weft://topic/<id>`、`weft://module/<id>`，裸 `weft://asset/<id>` 和翻译用的 `[[WEFT_KEEP_N]]` 占位符，在编辑、渲染和 AI 翻译中都保持原样。

## 撤销与重做

按 `⌘Z` 撤销，`⇧⌘Z` 重做。顶栏的「操作历史」面板列出可撤销的记录。历史有两层。

| 层 | 范围 | 规则 |
| --- | --- | --- |
| 会话撤销栈 | 本次 Studio 会话里的素材库、文档、画布、音频、任务和系统操作 | 最多 60 条。同一个编辑对象在 1.5 秒内的连续修改合并成一条，保留最早的撤销点和最新的重做点 |
| 服务端 `change_log` | 批量标签、阶段、评分和删除等写入 vault 的变更 | 保留最近 100 条，重启后仍可撤销和重做 |

会话栈里每条记录带范围标签，关联了服务端变更的记录带「已同步」标记。面板还有「服务端变更」区，显示「影响 N 项」和「已撤销」状态，可以直接撤销或重做。撤销失败时，这一条会回到栈里，不会丢失。撤销之后做新的操作，会清空会话栈里的重做记录。

服务端 API 如下，`change_id` 省略时作用于最近一条可操作的记录。自动化脚本请显式传 ID，避免被同时写入的自动化规则抢先。

```text
POST /api/v1/changes:apply
{"asset_ids": ["<asset_id>"], "add_tags": ["m17-verify"]}
→ {"change_id": "<change_id>", "affected_count": 1}

POST /api/v1/changes:undo
{"change_id": "<change_id>"}
→ {"undone_change_id": "<change_id>", "restored_count": 1}

POST /api/v1/changes:redo
{"change_id": "<change_id>"}
→ {"change_id": "<change_id>", "restored_count": 1}

GET /api/v1/changes?limit=40
```

每条 `change_log` 记录保存变更前后的状态、操作者、摘要和影响数量，以及 `undone` 标记。撤销会恢复变更前的状态，包括把被删除的素材找回来，并标记该记录已撤销。重做重新写入变更后的状态并清除标记。自动化规则写入的标签变更会记为 `engine:<slug>`，同样可以撤销。项目文档的修改不走这一层，由下面的「历史版本」负责。

## 回收站

删除素材是软删除：素材设置 `deleted_at`，从素材库、搜索和音乐库里消失，但仍保存在 vault 里。顶栏「操作历史」面板的第二个标签「回收站 (N)」列出这些素材，显示删除时间和「剩余 N 天」，保留期为 30 天。每一项可以「还原」，也可以「永久删除」，永久删除需要再点一次「确认删除」。

| 请求 | 说明 |
| --- | --- |
| `GET /api/v1/vault/trash` | 返回 `{items, total}`，每项含 `deleted_at` 和 `retention_days_left` |
| `POST /api/v1/vault/trash:restore` | 请求 `{"asset_ids": [...]}`，返回 `{restored_ids, restored_count}` |
| `DELETE /api/v1/vault/trash/{id}` | 永久删除一个已在回收站的素材，返回 `{"deleted": "<id>"}` |

命令行：

```sh
weft trash ls --no-daemon --json
weft trash restore <asset_id>... --json
```

`weft trash ls` 是只读视图，输出 `items` 和 `total`。`restore` 会写入 vault，请在需要时再用。永久删除只能通过 Studio 或 API 完成。

回收站里的内容不会自动过期删除。清理由 vault GC 完成，它会回收超过保留期且没有其他资产引用的 blob。`POST /api/v1/admin/vault/gc` 不传 `retention_seconds` 时使用 30 天，与回收站窗口一致。命令行 `weft vault gc` 的默认保留期是 24 小时，会清掉超过一天的回收站内容。想与 30 天窗口一致，请显式传 `--retention 720h`。

## 项目历史版本

保存项目文档时，如果 Markdown 与当前内容不同，Weft 会先把旧版本完整存为一份历史版本，包含标题、摘要、Markdown、操作者、原因、字数和时间，每个项目保留最新的 30 份。

在项目编辑器顶部点「历史版本」，打开历史版本抽屉。每一份显示保存者、字数和相对当前草稿的行数差异（例如 `+3 −1 行`），可以先「预览」再「还原」。还原本身也可以撤销：还原前 Weft 会把当前草稿存成新的一份历史版本，在会话里按 `⌘Z`，或者回到抽屉还原那一份，就能找回当前草稿。只读 vault 不能还原。

| 请求 | 说明 |
| --- | --- |
| `GET /api/v1/projects/{id}/revisions` | 返回 `{items}`，最新的在前，每项含完整的 `markdown_doc` |
| `POST /api/v1/projects/{id}/revisions/{revision_id}:restore` | 还原所选版本，返回 `{"restored": true, "revision_id": "..."}` |

历史版本只记录项目文档本身。中英文对照版本仍保存在 `content_translations`，不受影响。

## Migration 011 与诊断

Migration `011` 新增 `audio_tracks`、`audio_playlists`、`audio_playlist_items` 和 `project_revisions` 四张表，并给 `change_log` 增加 `entity_kind`、`redo_payload_json` 和 `undone_at` 三列。它是增量迁移，现有素材、项目和 ID 不变，并带有对应的 down 脚本。

升级前先停止 daemon，备份 vault、媒体目录和 owner-only 凭据文件。升级后运行 `weft doctor --json`，确认 `schema_version` 为 `11`，并且 `audio_tracks` 和 `trash_count` 是整数。`trash_count` 是回收站里的素材数量。以只读方式打开的 vault（不是 leader daemon 的进程）会用 `DAEMON_REQUIRED` 错误拒绝所有会修改音频、歌单、回收站、重做和历史版本的请求，请改连正在运行的 daemon。

## 排障

1. 撤销没有反应：先看「操作历史」里是否有记录。会话栈只在当前页面有效，刷新后只剩服务端 `change_log`。
2. 重做按钮是灰的：重做记录在撤销之后做了新操作时会被清空。服务端记录仍可用 `POST /api/v1/changes:redo` 并显式传 `change_id`。
3. 找不到删除的素材：先查回收站，再查 `weft trash ls --no-daemon --json`。已永久删除或被 GC 回收的内容无法恢复。
4. 反向链接为空：确认引用写的是 `weft://project/<id>` 或完整的 `[[项目标题]]`，保存之后再刷新面板。
5. 历史版本为空：只有在 Markdown 发生变化的保存之后才会产生新的版本。

相关阅读：[音频库与移动端体验指南](audio-library-and-mobile-ux.md)、[创作工作流与 Studio 工艺](creator-workflow.md)、[M17 规格](../openspec/specs/audio-mobile-markdown-undo/spec.md)。
