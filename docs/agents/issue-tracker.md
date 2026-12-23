# 本地 Markdown 工单

- 每个功能使用 `.scratch/<feature>/`，需求写入 `spec.md`。发布工单即在该目录内创建文件，不调用外部工单系统。
- 每张工单独立放在 `issues/NN-<slug>.md`，编号从 01 起。按给定路径或功能及编号读取。顶部 `Status:` 使用[分流标签](triage-labels.md)，讨论追加到 `## Comments`。
- 使用 `/wayfinder` 时另建 `map.md`，保留 Notes、Decisions-so-far、Fog。子工单以 `Type:` 区分 research、prototype、grilling、task。此流程的工作状态另用 `Status: claimed` 和 `Status: resolved`。
- 依赖写作 `Blocked by: 01, 02`。按编号领取首个未完成、未被领取且依赖已解决的工单。先保存 claimed，完成后在 `## Answer` 追加结论、改为 resolved，并将摘要与链接写回 map.md。
