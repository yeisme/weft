# 模板、自动策展与评审

## 从模板开始

打开沉淀库中的「模板」，或在新建文档、画布和调研计划时选模板。文档支持 `{{title}}` 占位符。画布会重新分配节点 ID，另存时把引用对象变成便签，保留文字、位置和连线。调研话题取第一条监听计划作为模板。新话题的监听默认关闭，核对来源和 Agent 后手动开启。画布或话题刚创建时可在模板页撤销，后续编辑会使撤销失效。

本地 Pack 可在已有的 templates 目录中放 JSON 文件。需要 kind 和对应的 payload，也可以把 payload 字段放在根对象。内置与 Pack 模板只读。

```json
{"slug":"brief","name":"创作提纲","kind":"document","payload":{"markdown_doc":"# {{title}}\n\n## 受众\n\n## 交付物"}}
```

## 启用自动策展

设置 → 技能 → 监听与自动策展。选定监听来源、技能和去向，点击「添加监听」。目录监听以一次扫描为一批，取最多 100 项。试跑仅读最近批次的样本，最多 12 项。调研简报优先提取变更要点。体检由目录监听服务每分钟检查是否到期，首次在下一次检查时运行，此后按 24 小时或 7 天的间隔运行。默认去抖 10 秒，每个绑定每小时最多 12 次。窗口内的重复触发会跳过。

默认去向是沉淀库收件箱。L1 生成可撤回的收件箱草稿，L2 等待采用后再进入收件箱。收入沉淀库仍需要明确操作。

## 评审与快照

从 Agent 菜单或设置的技能页打开「自动评审」。素材、文档和画布便签检查器仅在存在对应记录时显示历史。评审使用内置 weft-byok 的实时权限，read_only 拒绝写入和待审采用。confirm_all 与 workspace_write 允许通过快评的可逆小改。文档整篇替换、定稿修改与快评失败都要人工拍板。自动慢评仅在文档通过快评、仍需人工审批且选用本地回环地址的 BYOK 模型时运行（优先使用 Agent 指定的提供商，否则使用默认提供商），最多 15 秒。结果只供参考。快评核对素材、文档、任务和话题的 weft:// 引用以及 Markdown 标题层级。慢评在写事务提交后发起，超时、失败或未配置时仍可人工处理，已作出的决定不受迟到结果影响。拒绝或撤回时填写的偏好会进入现有私有品味规则，TASTE.md 按需生成。

评审写入与预写快照共用 SQLite 事务。文档同步保留 Revision。撤回不会覆盖后续修改，目标版本已变或快照已撤回时返回 HTTP 412。模板实例和自动评审分别持有撤销记录。升级会执行数据库迁移 024。

## 接口

以下路径以 `/api/v1` 为前缀，使用 Studio 主身份。

| 路径 | 支持操作 |
| --- | --- |
| /templates | GET 按 kind、q、locale 过滤，POST 提交模板或 board_id、project_id、topic_id |
| /templates/{id} | DELETE 用户模板 |
| /templates/{id}/instantiate | POST 可指定 title |
| /templates/{change_id}/undo | POST 撤销未改动的画布或调研话题 |
| /watch-skills | GET、POST |
| /watch-skills/{id} | PATCH、DELETE，另有 POST /dry-run |
| /eval/summary | GET 计数与最近记录 ID |
| /eval/runs、/eval/approvals | GET 支持 status、target_id，POST 使用 action、target_id、after_text、可选 revision |
| /eval/runs/{id}/showcase、/eval/runs/{id}/events | GET 预览或 SSE 进度 |
| /eval/approvals/{id}/decide | POST approve 或 reject |
| /eval/snapshots、/eval/snapshots/{id}/rollback | GET 列表，POST 撤回 |
| /eval/taste | GET、POST 复用 Playbook 品味规则 |

评审动作包括 inspect（文档只读）、patch_doc、rewrite_chapter、asset_summary、canvas_note。自动策展内部还使用 inbox_draft。拒绝和撤回可附 preference、kind 和 scope。kind 沿用 prefer、avoid、craft。其他高风险工具仍通过原有 Agent 提案机制处理，没有可用提案处理器时阻止直接执行。
