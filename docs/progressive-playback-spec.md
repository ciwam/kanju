# 边下边播（渐进式流式播放）功能需求与边界条件

> 范围：将现有"下载完成后才开始播放"的逻辑，重构为**下载与即时解码播放并行**的渐进式流式播放。
> 本文档聚焦**功能需求（FR）**与**边界条件（BC）**，并附需求→代码的实现映射。

---

## 1. 背景与目标

### 1.1 重构动机
- **在线播放（现状）**：`Player.jsx` 用 hls.js `loadSource(真实上游地址)` 实时、串行逐段向上游 CDN 拉取。单段回包慢于播放码率即缓冲区见底 → 卡顿。此前的 stall recovery / buffering overlay 均在该链路上打补丁，治标不治本。
- **下载（现状）**：`downloadManager` 以 6 路并发把整集一次性搬入 IndexedDB，体感"挺快"，但**必须全部下完**（`status="completed"`）才允许播放。
- **目标**：将"实时逐段拉上游"替换为"播本地已缓存、缺口等下载追上"，从根上隔离上游抖动。

### 1.2 重构范围
| 项 | 改造前 | 改造后 |
|---|---|---|
| 播放时机 | 等 `completed` 后才播 | manifest 就绪即播，缺口轮询等待 |
| 播放数据源 | 上游实时拉取 | IndexedDB 本地读取 |
| 缓冲依赖 | 下游→上游网络往返 | 本地命中 + 下载追赶 |
| 模式 | 仅离线"下完再播" | **在线播放** 与 **边下边播** 并存 |

---

## 2. 整体架构（两条正交引擎）

```
        ┌─────────────────────────────┐
        │   downloadManager (下载引擎)  │  独立运行，可后台持续
        │ 解析 m3u8 → 并发抓取 seg/key/map │
        │ 写入 IndexedDB(kanju-offline) │
        └──────────────┬──────────────┘
                       │ 通过 downloadId 关联
        ┌──────────────▼──────────────┐
        │ OfflinePlayer + OfflineLoader │  播放引擎
        │ 自定义 hls.js Loader 从本地读 │
        │ 缺失分片 → 轮询等待下载出现   │
        └─────────────────────────────┘
```

- 下载引擎与播放引擎**不共享运行时状态**；在线播放链路完全不碰 IndexedDB，与边下边播正交。
- 关联键 `downloadId`：`dlId = ${subjectId}::${sourceName}::${channelName}::${epTitle}`（`SubjectDetail.jsx`），用于下载记录 ↔ 播放 ↔ 下载列表三方互通。

---

## 3. 功能需求（FR）

### FR-1 渐进式下载（并行下载）
- 解析出 m3u8 的 `segments/key/map` 后**立即**构建并持久化本地清单 `localPlaylist`（`kanju://` 虚拟协议），而非全部下完才生成。`downloadManager.js:244`
- 分片以 **数组下标** 作为确定性存储 key（`seg/0`、`seg/1`…），保证 6 路并发 worker 不冲突。`downloadManager.js:284-294`
- 优先抓取 `key/map` 等关键元数据，使播前缀前通常已就绪。`downloadManager.js:256-278`
- 直播流（`!#EXT-X-ENDLIST`）直接拒绝下载，不允许进入边下边播。`downloadManager.js:219-221`

### FR-2 即时解码播放（无需等待完整下载）
- `OfflinePlayer` 在下载记录存在 `localPlaylist` 时即可起播（不要求 `completed`）。`OfflinePlayer.jsx:143-145`
- `OfflineLoader` 遇到尚未下载的分片**不报错**，而是轮询 IndexedDB 直到该分片出现，hls.js 因此播放已缓存前缀、缺口等下载追上。`OfflinePlayer.jsx:23-37`

### FR-3 数据缓冲管理
- 边下边播复用 `createHlsConfig()` 的预缓冲策略（`maxBufferLength=120s`、`maxBufferSize=300MB`、`backBufferLength=30s`），常态向前预缓存约 2 分钟。`hlsConfig.js:25-31`
- **离线模式关闭 hls.js 自身加载超时**（`fragLoadingTimeOut=0`、`manifestLoadingTimeOut=0`），将"等待分片"的职责完全交给 `OfflineLoader` 的轮询，避免缺失分片被误判 fatal。`OfflinePlayer.jsx:204-205`

### FR-4 播放进度与下载进度同步
- 下载进度通过轻量 pub/sub（`subscribe` / `emit`）实时广播 `{status, totalSegments, downloadedSegments, sizeBytes}`。`downloadManager.js:44-58`
- 播放器订阅该状态，显示"边下边播 · 已缓存 X/N"徽标。`OfflinePlayer.jsx:239-281`
- **位置连续**：在线 ↔ 边下边播切换时，记录当前 `video.currentTime` 作为 `startPos` 带入新播放器，复用同一播放位置，不从头看。`SubjectDetail.jsx:601-602`、`OfflinePlayer.jsx:122-128`

### FR-5 网络中断容错
- **下载侧**：每路下载持 `AbortController`，单段请求失败由 hls.js/原生 fetch 重试；整集 `status` 失败置 `error` 并写入错误文案。`downloadManager.js:353-413`
- **播放侧**：`OfflineLoader` 轮询等待分片时，若下载记录变为 `error`/`deleted` 或不存在，立即抛错并交由 hls.js fatal 处理，避免无限空转。`OfflinePlayer.jsx:30-33`
- **暂停/取消/续传**：
  - 暂停（`pauseDownload`）：保留已存分片，状态置 `paused`，可后续 `resumeDownload` 从断点继续。`downloadManager.js:452-489`
  - 取消（`cancelDownload`）：中止并删除整条记录与分片。`downloadManager.js:461-473`
- 等待分片设 **10 分钟上限**，超时抛错兜底。`OfflinePlayer.jsx:24`

### FR-6 仅已下载部分可播放的约束
- **HLS（m3u8）**：清单列出全部分片，未下好的段通过轮询等待出现 → 仅"已下载前缀"可流畅播放；用户 seek 到未下载区域时，播放头停在已缓存末尾、等待下载追上，不能越过缺口直接解码。`OfflinePlayer.jsx`（OfflineLoader 轮询）。
- **直链文件（mp4 等）**：下载引擎改为**分片流式写入** IndexedDB（`downloadManager.downloadFile`，1MiB `chunk/i`，实时更新 `sizeBytes`/`totalBytes`/`mimeType`）；播放端由 Service Worker `kanju-sw.js` 拦截同源 `/__kanju_local__/<id>`，按 HTTP Range 从已下分片读出并返回 `206`，浏览器原生解码已下前缀、随下载推进续要后续 Range，实现**无缝边下边播**（下载与解码并行、互不阻塞）。`kanju-sw.js` + `OfflinePlayer.jsx`（SW 路径）。
  - **前提**：Service Worker 仅在安全上下文（https 或 localhost）生效；非安全上下文（如 http 局域网 IP）SW 不可用，自动降级为"整片下完再播"（blob 播放），体验回退但不报错。
  - 非 faststart（moov 在文件尾部）的 mp4：浏览器需先定位 moov，若总长度未知则只能等整片下完，属源固有限制，非实现缺陷。

### FR-7 双模式并存与默认配置
- 在线播放与边下边播**两个按钮并存**（详情页内联播放器、以及 `/player` 路由），互不影响。`SubjectDetail.jsx:1037-1134`
- **admin 可配置默认方式**：`settings` 表 `default_play_mode`（`online`/`progressive`，默认 `online`）。
  - 后端：`GET /api/settings/defaultPlayMode`（需登录）、`POST`（仅 admin，值仅接受两者之一）。`auth.go:386-413`
  - 前端：详情页挂载拉取默认值，选集时按默认方式起播（`playEpisode`）；设置页提供双按钮选择器。`SubjectDetail.jsx:139-142, 614-628`、`Settings.jsx:273-289`
- 播放中临时切换单集**不**改变全局默认；历史页（无源信息）恒为普通在线播放，不受影响。

### FR-8 缓存互通（避免重复下载）
- 切换/再点同一集时，依 `dlId` 规则重建 id，先查 `getDownload(did)`：已存在（含 `paused`）则复用或续传，不重复下载。`SubjectDetail.jsx:583-597`
- 看完一集自动留存于"我的下载"，可离线重看；在线播放则不留痕。

---

## 4. 边界条件（BC）

| 编号 | 边界 | 行为约束 |
|---|---|---|
| **BC-1** | **媒体类型** | HLS(m3u8) → 边下边播全功能；直链文件(mp4 等) → 经 SW 边下边播（安全上下文），否则降级"下完再播"；iframe → 不支持。 |
| **BC-2** | **直播流** | 无 `#EXT-X-ENDLIST` 一律拒绝下载与边下边播（离线/流式均不支持）。`downloadManager.js:219` |
| **BC-3** | **iframe 源** | 取流类型为 `iframe` 时，`runDownload` 置 `error="不支持离线下载"`，边下边播按钮**隐藏**。`downloadManager.js:367-375` |
| **BC-4** | **直链文件播前缀** | 分片下载 + SW Range 代理后已可播前缀；仅非安全上下文（SW 不可用）维持"整 blob 下完再播"。`kanju-sw.js` |
| **BC-5** | **IndexedDB 配额** | 单集可达数百 MB~GB，受浏览器配额限制；可能写入失败或触发 eviction，需 UI 提示空间/失败。 |
| **BC-6** | **缓存 key 规则** | 必须严格按 `${subjectId}::${sourceName}::${channelName}::${epTitle}` 重建 id，否则与下载列表失配、重复下载。 |
| **BC-7** | **加密 key/map 前置** | AES-128 key、fMP4 的 EXT-X-MAP 须在播前缀前就绪；缺失时 `manifest` 解析后首段即等待，不提前解码。 |
| **BC-8** | **下载状态机** | `queued → downloading → {paused | completed | error | deleted}`；`downloading` 中重复 `downloadEpisode` 被忽略，`paused` 走续传。`downloadManager.js:426-429, 480-488` |
| **BC-9** | **后端 SQLite 并发** | 后端 `SetMaxOpenConns(1)`：**不得**在持有未关闭 `*sql.Rows` 时再发起 Query/Exec（会死锁）。`/media` 代理为流式透传，不持长事务。 |
| **BC-10** | **等待分片超时** | `OfflineLoader` 单分片等待上限 10 分钟；超时抛错，避免下载彻底停止后播放端无限自旋。`OfflinePlayer.jsx:24,36` |
| **BC-11** | **清单缺失兜底** | `kanju://.../manifest` 解析时若 `localPlaylist` 不存在 → 抛 "离线清单缺失"，播放器转错误态。`OfflinePlayer.jsx:46` |
| **BC-12** | **离线导出/分享** | `exportDownload` 仍要求 `status==="completed"`，边下边播中途不可导出整片（仅可播放已缓存前缀）。`downloadManager.js:577` |

---

## 5. 下载状态机

```
            downloadEpisode(新)
                   │
                   ▼
   queued ──► downloading ──┬── (正常完成) ──► completed
                            ├── (pauseDownload) ──► paused ──►(resumeDownload)──► downloading
                            ├── (cancelDownload) ──► deleted (记录+分片删除)
                            └── (错误/网络中断) ──► error
```

- 边下边播可在 `downloading`/`paused`/`completed` 任一阶段起播（file 仅限 completed）。
- `completed` 后补 `#EXT-X-ENDLIST` 语义、可离线导出；中途为"缺口等待"态。

---

## 6. 实现映射（需求 → 代码位置）

| 需求 | 关键位置 |
|---|---|
| FR-1 渐进式下载 | `downloadManager.js:208-300`（解析即写 `localPlaylist`、下标分片 key） |
| FR-2 即时解码 | `OfflinePlayer.jsx:152-235`（manifest 就绪即起播） |
| FR-3 缓冲管理 | `hlsConfig.js:14-73`、`OfflinePlayer.jsx:204-205`（离线关闭超时） |
| FR-4 进度同步 | `downloadManager.js:44-62`（pub/sub）、`OfflinePlayer.jsx:239-281`（徽标）、`SubjectDetail.jsx:601-602`（startPos） |
| FR-5 容错 | `downloadManager.js:353-473`（暂停/取消/续传）、`OfflinePlayer.jsx:23-37`（分片等待+停止检测） |
| FR-6 已下载约束 | `kanju-sw.js`（直链 Range 代理）/ `OfflinePlayer.jsx`（SW 路径 + 降级）/ `downloadManager.js`（分片下载） |
| FR-7 双模式+默认配置 | `auth.go:386-413`、`api/index.js:252-262`、`Settings.jsx:273-289`、`SubjectDetail.jsx:139-142, 614-628`、`Player.jsx:55-60` |
| FR-8 缓存互通 | `SubjectDetail.jsx:583-597`（`getDownload` 复用/续传）、`dlId` 规则 |

---

## 7. 已知约束 / 待明确项

1. **方案取舍**：采用"清单全列 + 缺失段轮询重试"（方案 A），未采用"清单只列前缀、当 live 流"（方案 B）。方案 A seek 友好、复用 VOD 逻辑。
2. **直链文件边下边播依赖 Service Worker**（同源 Range 代理，实现无缝渐进播放）；非安全上下文（http 局域网）SW 不可用，降级"下完再播"，属预期降级而非缺陷。若需 http 局域网也支持，可在反向代理启用 TLS，或后续增加后端流式 Range 代理。
3. **等待分片 10 分钟上限**：若某一分片永久缺失（源失效），播放端将超时报错而非无限等待；需配合"已自动过滤失效源"提示。
4. **IndexedDB 配额**未做主动管理（如 LRU 清理），长期大量离线可能触发浏览器配额上限，建议后续补充"缓存上限/自动清理"策略。
5. **离开播放页后下载继续**：`downloadManager` 为独立引擎，退出页面仍在下载；回来时"我的下载"已自动包含该集——此为预期行为，但需在 UI 明示进行中任务。
6. **后端改动需重新构建并重启**：新增 `settings` 路由/处理器后，须 `build.sh run` 或 `build.sh release` 重建二进制（前端 embed 进二进制）才对运行实例生效。
