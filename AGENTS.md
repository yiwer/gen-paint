# Gen Paint

单个 ESM 包，面向通用平面设计。规范入口是 [spec/standard.md](spec/standard.md)。公共调用使用 `gen-paint`、`gen-paint/publish`、`gen-paint/decode` 和 `gen-paint/paint`。

- 修改公开行为时同步更新正文、JSON Schema、类型声明与[各版合规向量](conformance/README.md)。留意设计、输入、表达式和绘制各自的版本。
- 运行 `npm test`。类型声明变更另跑 `npm ci` 和 `npm run test:types`。图形变更按 [合规说明](spec/conformance.md)、[出版配置](spec/publication.md#验证)、[编辑出版配置](spec/editorial.md#验证)和[动态设计](conformance/README.md)重出十组回归样例（含目录与月报）并运行 `npm run test:board` 和 `npm run board -- out/board`，做字形与 SVG 对照。
- 保持零外部 npm 运行时依赖。排版依赖随包交付，用 `npm run build:engine` 从锁文件重建，勿手改 `src/vendor/`。不要使用应用数据库、宿主字体、系统时钟或未声明的网络资源来决定成像。

## Agent skills

### Issue tracker

本地工单放在 `.scratch/<feature>/`，见 [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md)。

### Triage labels

采用五个默认标签，见 [docs/agents/triage-labels.md](docs/agents/triage-labels.md)。

### Domain docs

单一领域使用 `GLOSSARY.md` 和 `docs/adr/`，见 [docs/agents/domain.md](docs/agents/domain.md)。
