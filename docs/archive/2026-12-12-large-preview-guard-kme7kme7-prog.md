# 2026-12-12 · 在线预览超大作品先提示再加载 · kme7kme7

- 负责人：kme7kme7 ｜ 执行 AI：pi（coding agent）

## 本轮目标

查看页遇到入口 HTML 特别大的作品时，先提示文件大小和卡顿风险，再由用户选择「仍在本页加载」或「在新标签页打开」。普通作品保持直接加载，探测失败不能卡住查看器。只改 Gallery 前端，不改作品文件、数据、后端、nginx 或 CSP。

## 改动

- 新增 `site/scene-size.js`（未提交）：
  - `LARGE_SCENE_BYTES = 8 * 1024 * 1024`。
  - `contentProbeUrl` 把同源或跨源的 `/v/<token>/...` 映射为同 host 的 `/c/<token>/`，其他场景（数据包的 `results/...`）原样使用。
  - `probeSceneBytes` 对探测 URL 发 `HEAD`（`mode: cors`、`cache: no-store`，5 秒截止），先读 `Content-Range: bytes X-Y/TOTAL` 的 TOTAL，再读 `Content-Length`。非 2xx、异常、超时、缺长度都返回 `null`。
  - `sceneBytes` 优先返回有效的已知 `r.bytes`，否则才探测；`isLargeScene` 判断是否达到阈值。
- `site/app.js` 的 `createViewer` / `load()`（未提交）：
  - 已知 `r.bytes >= 0` 时不再请求；达到阈值先渲染大文件面板，不设置 iframe `src`。
  - 没有已知大小时先显示「正在确认文件大小…」的 loader，再根据探测结果直接挂 iframe 或显示大文件面板。
  - 面板显示 `formatBytes(size)` 和两个操作：「仍在本页加载」直接挂 iframe 并走原有 `watchViewerFrame`；「在新标签页打开」用 `window.open(workFrameUrl(r.scene, query), '_blank', 'noopener')` 打开 `/v/` 场景本身。
  - 用户确认本页加载后，同一查看器内该作品的重载直接挂载、不再探测；切换作品、换查询、关闭栏或离开时用 pane 世代号和作品 id 丢弃过期探测结果。
- `site/style.css`：只给 `.loader-actions` 增加按钮排列和深色加载层上的对比度。
- `site/i18n-gallery.js`：补本轮查看页文案的英文。
- `test/scene-size.test.mjs`：覆盖 URL 映射、8 MiB 阈值、已知 bytes 不发请求、HEAD 长度与 Content-Range、失败/缺长度返回 `null`。

## 决策

- 阈值取 8 MiB。对 3 件已知问题作品和 40 件随机已验证社区作品做 HEAD identity 实测，只有这 3 件达到阈值（约 12.55、20.67、21.55 MiB），其余最大约 4.36 MiB、p90 约 1.2 MiB。
- 只测入口文档，不下载正文。卡顿来自单个巨大 HTML；多文件作品的其他资源不在本轮探测范围。
- `/v/` 只是约 4 KB 外壳，真实 HTML 在 `/c/`，所以 HEAD 回退优先改写为 `/c/`。浏览器不能强制 `Accept-Encoding: identity`，生产 gzip 响应常常没有 `Content-Length`；Gallery 的 CSP `connect-src` 也不含 `w.arenaofbias.icu`，HEAD 到 `/c/` 可能被挡住。因此生产上目前主要依赖后端目录里的 `r.bytes`；HEAD 只作为可用时的回退，任何失败都直接按普通作品加载。
- 用户选择新标签页不标记为已确认本页加载；之后重载仍会重新判断。用户选择本页加载后才跳过后续探测，符合重载保持原行为、提示面板仍可重新走 `load` 的要求。
- 不改 nginx、CSP 或后端来让 HEAD 可用。

## 验证

- `npm run check`：通过，125 个文件 / 0 错误。
- `npm test`：通过，173/173（含本轮新增 6 项）。
- 未跑：`npm run build`、`CI=1 npm run check:intake` —— 本轮不涉及数据包、收录或构建产物，且没有私有数据包读取。
- 未做：真实浏览器/真机目检大文件面板和 HEAD 被 CSP 拦截的现场路径 —— 未构建含私有数据的站点；逻辑层以单元测试覆盖。

## 明确没做

- 未修改作品源码、数据包、作品资源、后端、nginx 或 CSP。
- 未 commit、push、合并或部署。
- 已用公开 `GET /api/bootstrap` 核对：当前 5839 条 works 均无 `bytes` 字段。现网 HEAD `/c/` 在默认 gzip 下也无 `Content-Length`，且 Gallery CSP `connect-src` 不含 `w.arenaofbias.icu`。因此在后端稳定下发 `bytes`（或另行放开探测）之前，超大作品仍会走直接加载回退，不会出现提示。

## 遗留物

工作区新增或修改但未提交：

- `site/scene-size.js`（新增）
- `test/scene-size.test.mjs`（新增）
- `site/app.js`
- `site/style.css`
- `site/i18n-gallery.js`
- `HANDOFF.md`
- `docs/archive/2026-12-12-large-preview-guard-kme7kme7-prog.md`（本文件）

## 下一步建议

- 若生产目录长期没有 `r.bytes`，可在后续获得授权时单独评估：由后端稳定提供入口字节数，或是否允许 Gallery 对 `/c/` 做 HEAD。两者都不在本轮范围。
- 真实浏览器验收时重点看：大文件面板在 A/B 并排、关闭一栏、快速切换作品时的挂载位置，以及新标签页打开的是 `/v/` 场景而非查看页 hash。

## 2026-12-13 更新 · 改为消费公开 `large` 标记

- 后端目录现在公开布尔 `large`（入口 HTML ≥ 8 MiB），访客不再收到 `bytes`。删除对 `/c/` 的 HEAD 探测及 `contentProbeUrl` / `probeSceneBytes` / `sceneBytes`，不再用浏览器探测文件大小。
- `site/scene-size.js` 保留 `LARGE_SCENE_BYTES` 与 `isLargeScene`，新增 `shouldWarnLargePreview(work) => work?.large === true`。
- `site/app.js` 的 `load()` 只按该布尔判断：为真时不设 iframe `src`，显示「文件较大，加载和操作可能卡顿。」和两个按钮；为假或缺失时直接挂载。公开访客没有精确大小时不显示「文件大小」行。本页加载后仍走 `directLoads` 直接重载，新标签页仍打开 `/v/` 场景。
- `site/i18n-gallery.js` 删除不再使用的「正在确认文件大小…」「文件大小：」文案，保留主提示。
- `test/scene-size.test.mjs` 删除 HEAD/probe 用例，改为覆盖 8 MiB 阈值及 `large` 为 true / false / 缺失 / 非布尔时的判断。
- 验证：`npm run check` 125 个文件 / 0 错误；`npm test` 169/169。未跑 `npm run build`、`CI=1 npm run check:intake`；无私有包读取，未做真实浏览器目检。未 commit、push 或部署。
