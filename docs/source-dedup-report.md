# 站源配置去重与规范化报告

> 生成时间：2026-08-01
> 范围：`site_source` 表（dev 库 `data/kanju.db` 与 dist 库 `dist/data/kanju.db` 当前均为 10 行，内容一致）
> 类型：全部为 MacCMS `json_api` 源

---

## 一、核心结论速览

1. **量子 M3U8 资源 与 `lzm3u8` 是否同一资源站？**
   是。两者的 host 都是 `cj.lziapi.com`，**量子 M3U8 资源本质上就是"量子资源"站的 `lzm3u8` 播放源（子源）过滤视图**。

2. **是否存在重复？**
   存在**功能性重叠**，但**不是应删除的硬重复**：
   - "量子资源"（通用源）在获取详情时会返回该站所有播放源（含 `lzm3u8`、`liangzi` 等），其内容已覆盖"量子 M3U8 资源"。
   - 但"量子 M3U8 资源"是"仅 m3u8"的过滤视图，在**纯 m3u8 检索、离线下载（应用优先选 m3u8 分片）**场景有独立价值，且是 failover 整段切换所必需的写法。
   - 结论：**保留**，但必须明确标注两者关系，避免日后误判为独立站。

3. **`liangzi` 子源现状**
   仅作为"量子资源"通用源详情返回的一个播放源名称存在，**没有独立配置行**，不属于重复，也无需新增（除非想单独建"量子直链资源"入口）。

4. **命名/结构规范问题**
   发现 1 处真实的写法不一致（详见第四节），但其成因是 failover 逻辑约束，**不宜直接"改整齐"而不同步改 failover 逻辑**，否则会破坏主备切换。

---

## 二、站源 ↔ 子源对应关系（按 host 归并）

> 说明：本项目以 `base_url` 为一行（一个 `site_source`），而 MacCMS 的 `from` 参数（如 `lzm3u8`、`liangzi`、`dbm3u8`）是站内的"播放源/子源"标识，由站点详情的 `vod_play_from` 字段动态返回。下表区分"资源站（host）"与"配置行（site_source）"两层。

| 资源站 host | 配置行（中文名 / id） | 角色 | 包含的 `from` 子源（播放源） | 是否重复 |
|---|---|---|---|---|
| `cj.lziapi.com`（量子主） | 量子资源 / 1 | 通用源（返回全部 from） | `liangzi`、`lzm3u8` … | 基准 |
| `cj.lziapi.com`（量子主） | 量子M3U8资源 / 2 | `from=lzm3u8` 过滤视图 | 仅 `lzm3u8` | 与行 1 同站、内容重叠（保留） |
| `cj.lzcaiji.com`（量子备） | ——（仅作行 1/2 的 backup） | 备份站 | 同主站 | —— |
| `caiji.dbzy5.com`（豆瓣主） | 豆瓣资源 / 5 | 通用源 | `dbzy`/`dbm3u8` … | 基准 |
| `caiji.dbzy5.com`（豆瓣主） | 豆瓣M3U8资源 / 6 | `from=dbm3u8` 过滤视图 | 仅 `dbm3u8` | 与行 5 同站、内容重叠（保留） |
| `dbzy.tv`（豆瓣备） | ——（仅作行 5/6 的 backup） | 备份站 | 同主站 | —— |
| `jyzyapi.com` | 金鹰资源网 / 3 | 通用源 | （单源） | 独立 |
| `api.ffzyapi.com` | 非凡资源 / 4 | 通用源 | （单源） | 独立 |
| `bfzyapi.com` | 暴风资源站 / 7 | 通用源 | （单源） | 独立 |
| `jszyapi.com` | 极速资源站 / 8 | 通用源 | （单源） | 独立 |
| `subocaiji.com` | 速博资源网 / 9 | 通用源 | （单源） | 独立 |
| `api.zuidapi.com` | 最大资源网 / 10 | 通用源 | （单源） | 独立 |

**对称性观察**：凡是支持 m3u8 的站（量子、豆瓣）都采用"通用源 + M3U8 过滤源"两行模式；其余 6 个站只有通用源。这是一个**系统性、有意为之**的模式，不是误配。

---

## 三、逐条对应关系与去重判定

### 1. 量子资源（id=1）
- base_url：`https://cj.lziapi.com`（host 模式）
- search：`/api.php/provide/vod/at/josn/?ac=list&wd={search}`
- detail：`/api.php/provide/vod/at/josn/?ac=detail&ids={id}`
- backup：`https://cj.lzcaiji.com`
- 子源：`liangzi`、`lzm3u8` 等均由此行详情动态返回。**这是"量子"站的基准入口。**

### 2. 量子M3U8资源（id=2）⚠️ 重点
- base_url：`https://cj.lziapi.com/api.php/provide/vod/from/lzm3u8/at/josn/`（**完整 URL 含路径**）
- search：`?ac=list&wd={search}`（**仅查询串**）
- detail：`?ac=detail&ids={id}`
- backup：`https://cj.lzcaiji.com/api.php/provide/vod/from/lzm3u8/at/josn/`
- **判定**：host 与行 1 完全相同（都是 `cj.lziapi.com`），仅多了一段 `from/lzm3u8/` 路径过滤。即 **行 2 = 行 1 的 `lzm3u8` 子源的独立视图**。
- **是否重复**：功能性重叠（行 1 已含 lzm3u8 内容），但因离线下载/纯 m3u8 检索/failover 整段切换的需求，**建议保留**，并在命名或备注中明确"这是量子站的 lzm3u8 子源视图"。

### 3. liangzi 子源
- 仅作为行 1 详情返回的播放源名称之一，**无独立配置行**。当前不属于重复，也不建议盲目新增（否则会与行 1 形成真正的冗余）。

### 4. 豆瓣资源（id=5）/ 豆瓣M3U8资源（id=6）
- 与量子完全对称：行 5 通用、行 6 = 行 5 的 `dbm3u8` 子源视图。结论同量子。

---

## 四、命名与结构规范性检查

### 问题 A（真实不一致）：`base_url` 语义不统一
- **规范写法**（行 1、3、4、5、7–10）：`base_url` = host，search/detail = 相对路径。
- **非规范写法**（行 2、6）：`base_url` = 完整 URL（含路径），search/detail = 仅 `?ac=...` 查询串。

⚠️ **成因不是随意为之，而是 failover 约束**：
后端 `netutil.go:242-247` 的备份切换逻辑是：
```go
oldBase := source.BaseURL
newBase := source.BackupBaseURL
if source.SearchURL != "" {
    source.SearchURL = strings.Replace(source.SearchURL, oldBase, newBase, 1)
}
source.BaseURL = newBase
```
它通过"在 search_url 中把主站整段替换成备站"来实现主备切换。行 2/6 把所有路径内联进 base_url、search 只留查询串，**正是为了让这段整站替换能一次性把 `cj.lziapi.com/.../from/lzm3u8/...` 换成 `cj.lzcaiji.com/.../from/lzm3u8/...`**。

→ **结论**：不要简单把行 2/6 的 base 改成 host 模式，否则 failover 会因 search 里找不到 oldBase 而拼接出错误 URL（`备份完整URL` + `相对路径` → 路径重复）。若坚持统一规范，必须**同步改造 failover 逻辑**（改为按 host 切换，而非字符串替换 search）。

### 问题 B：中文名 ↔ 标识符一致性
- `量子资源` ↔ host `lziapi.com`（lzi = 量子拼音首字母）+ from `liangzi`（全拼）→ 逻辑自洽。
- `量子M3U8资源` ↔ from `lzm3u8`（lz + m3u8）→ 命名与子源标识一致。
- **隐患**：M3U8 行名 与 其对应的 `from` 标识之间的映射，目前**没有显式字段记录**（仅靠人脑/注释记忆），未来新增类似源时极易混淆。建议新增 `remark`/`from_source` 列或在 seed 注释中标明。

### 问题 C：`josn` 拼写
行 1/2/5/6 的路径均使用 `josn`（如 `.../at/josn/`）。这是 MacCMS 接口的实际拼写，**不是笔误，切勿"修正"成 `json`**，否则接口 404。

---

## 五、去重后的最终配置方案

### 方案 A（推荐，最小改动，零风险）
**不删除任何行**（10 行全部保留），仅做"关系标注 + 备注补充"：
1. 在 seed 注释或新增 `remark` 列中，明确：
   - 行 2「量子M3U8资源」= 行 1「量子资源」的 `lzm3u8` 子源视图（同一 host `cj.lziapi.com`）。
   - 行 6「豆瓣M3U8资源」= 行 5「豆瓣资源」的 `dbm3u8` 子源视图（同一 host `caiji.dbzy5.com`）。
2. 维持现有 URL 写法不变（保障 failover 正常）。
3. 如需统一观感，仅在 UI 展示层把"通用源 + 其 M3U8 子源"归为一组，但配置与 DB 不动。

### 方案 B（彻底去重，牺牲便捷性）
删除 行 2、行 6 两个 M3U8 过滤行，仅保留通用源（10 → 8 行）。
- 优点：彻底消除重叠，host 维度每个站唯一。
- 代价：失去"纯 m3u8 检索/离线下载"的独立入口；用户需从通用源返回的 `vod_play_from` 列表中手动挑选 m3u8 源。
- 技术可行性：通用源 search 是相对路径、failover 仅切 base，删除 M3U8 行不影响其 failover。

### 方案 C（最优雅，架构级去重）
每个资源站只保留**一行通用源**（如 8 行），把"按 `from` 过滤"的诉求从"多配置行"转移到**运行时选源**：前端/播放逻辑在通用源返回的 `vod_play_from` 里按用户需要选择 `lzm3u8` 等子源。
- 优点：配置极简、无重叠、无命名隐患，离线下载时仍能选 m3u8。
- 代价：需要改造前端选源/离线下载流程，工作量较大。

---

## 六、建议落地动作（待确认）

- 若采用**方案 A**：我可帮你给 `db_schema.go` 的 seed 段补充关系注释，并可选新增 `remark` 列 + 两行备注（不改 URL，不影响 failover）。
- 若采用**方案 B**：删除行 2、6 并同步清掉 `db_schema.go` 的 seed 调用与 `db_schema.go:249` 针对豆瓣M3U8 的 backup UPDATE。
- 若采用**方案 C**：属于功能改造，需另立任务评估前端改动。

> 请确认采用哪种方案，以及是否要我直接改 `db_schema.go`（以及同步两个库 `data/kanju.db`、`dist/data/kanju.db` 中的数据）。

---

## 七、实施记录（2026-08-01 · 方案 C 已落地）

用户选定 **方案 C**，已实施完毕：

1. **后端 `backend/db_schema.go`**
   - `seedPresetSources()` 删除 `量子M3U8资源`、`豆瓣M3U8资源` 两个 `seedSource` 调用（每站仅留通用源）。
   - 迁移段新增两条 `DELETE FROM site_source WHERE base_url = ?`（精确匹配两个 M3U8 的完整 URL），用于清理旧库中已 seed 的行；并删除原本针对「豆瓣M3U8资源」的 `backup_base_url` UPDATE（该行已不存在，变无意义）。
2. **数据库**（dev `data/kanju.db` 与 dist `dist/data/kanju.db`）
   - 已直接执行上述两条 DELETE，两库均从 10 行降为 **8 行**（id=2、id=6 已移除）。
   - 新二进制启动时会再次执行迁移 DELETE（幂等），因此全新/重启环境也会自动清理。
3. **前端：无需改动**
   - 经核查，前端 `SubjectDetail.jsx` 早已将详情返回的每个 `from`（如 `liangzi`、`lzm3u8`、`dbm3u8`）按 `ch.name` 渲染为「线路」，用户可逐集选择线路播放/离线下载（`downloadEpisodes` 使用所选 `ep.url`）。运行时子源选择能力已具备，移除独立 M3U8 行后体验不退化，且搜索结果不再因同站双行而重复。
4. **验证**
   - `CGO_ENABLED=0 go build` 通过；`./build.sh release`（含 gofmt/go vet）成功。
   - 运行时冒烟测试（`/api/sources`）返回 8 个源，确认 `量子资源`、`豆瓣资源` 保留，`量子M3U8资源`/`豆瓣M3U8资源` 已消失。

> 注意：若此前有运行中的旧二进制，请重启（`./kanju.sh restart`）以加载新 `dist/kanju`，否则旧二进制重启时会因 seed 逻辑把已删除的 M3U8 行重新加回。

---

## 八、选集线路名聚合（前端 · 2026-08-01）

> 注：本节与「五/七」的站源配置去重（方案 C）是两件独立的事。前者是**配置层**去重，后者是**前端展示层**去重。

### 背景
搜索影片后，每个站点会返回 ~20 个模糊匹配（同名/近似名）。原 `SubjectDetail.jsx` 的逻辑是：对**每一个匹配**都拉 `/detail`，再把所有匹配返回的「线路」全部塞进同一个站源盒子（`sourceEntries[].channels`）。结果同一站源盒子内同名线路被堆叠 20 次（如「量子资源」出现 40 条线路 = 20 匹配 × `liangzi`+`lzm3u8`），跨站源聚合高达 **196 条线路**，造成"选集显示异常"的 UI 混乱。

### 根因结论（前后端日志联合确认）
- 选集/子源**解析本身正常**：后端所有 `/detail` 均 `skippedNoSplit=0`、`emptyTitle=0`、`nonHttpUrl=0`，`playFrom` 解析正确。
- 异常纯粹是**前端过度合并模糊匹配**所致，并非解析缺陷。
- 附带发现「豆瓣资源」搜索 `results=0`（源站 `caiji.dbzy5.com` 仅回 bytes=57，疑似该站搜索接口异常），属独立的源站可用性问题。

### 实施（方案 B → 方案 B2：仅取最相关匹配）

改动文件：`web-react/src/views/SubjectDetail.jsx`

**1. 防御性工具函数（仍保留）**
- `mergeEpisodesByUrl(episodes)`：按 `ep.url` 去重选集，保留顺序。
- `mergeChannelsByName(channels)`：按 `ch.name`（trim 后）分组，同名渠道合并其选集（按 URL 去重），首个 `_sourceName` 保留。
- 这两个函数作为**防御性兜底**，用于处理任何残留的多渠道场景；但在 B2 之后，每个源只发一个匹配，因此它们实际作用于单匹配数据。

**2. 方案 B（按线路名聚合）落地后发现的设计缺陷**
B 仅合并了「线路名」维度，但**选集按 URL 并集**时把关过松：每个站点的 ~20 个模糊匹配中，只有第 1 个是最相关的真剧集（约 17 集），其余 19 个多为 1 集的电影版/解说版/全集版（标题如 `HD中字`/`HD`/`正片`/`电影解说`/`全集完结`），少数甚至是 49/78/27 集的另剪版。并集把这些噪声选集也拉进了盒子——实测「量子资源」`liangzi` 出现 **210 集**，标题混入「电影解说」「HD中字」，比不合并更乱。结论：问题不在「合并方式」，而在「喂给合并的数据本身就是 20 份噪声叠加」。

**3. 方案 B2（最终落地）：每源只取最相关（第 1 个）匹配的详情**
- 在 `searchSources` 的详情聚合段，把原来的 `d.items.map(...)` 改为 `[topItem].map(...)`，其中 `const topItem = d.items[0];`。
- 即**每个站点只对搜索结果第 1 个（最相关）匹配拉 `/detail`**，不再对全部 ~20 个模糊匹配做 `getDetail` + 并集。
- 诊断日志同步保留：`[Detail][EPISODES] source=... rawChannels=N mergedChannels=M` 与逐线路明细，便于运行时核对。

### 效果（B2）
- **详情请求量**：每源由「对全部 ~20 个模糊匹配各拉一次 `/detail`」降为「仅对第 1 个（最相关）匹配拉一次」。本次《悬案》实测：8 源中 2 源（豆瓣/金鹰）无结果，6 源有效 → 前端实际 `getDetail` 请求 **由 ~120 次（6×20）降到 6 次**。（极端满配 8 源均有结果时为 8 次，而非原 160 次。）
- **解析量**：后端 `/detail` 解析由每源 20 份降到 1 份，海量「电影解说/HD中字」等噪声匹配不再参与解析与合并。
- **加载耗时**：详情请求本身并行且单请求仅 222~528ms（实测）；前端须等最慢的 stream search（速博 5.74s）返回 `items[0]` 才发 detail，故「全部就绪」整体受 search 同步阻塞约数秒，但已彻底消除原 160 次 detail 的网络风暴与解析堆叠。
- **选集干净度**：每源得到干净的「真剧集」渠道（17 集，无「电影解说」「HD中字」噪声）。`mergeChannelsByName` 因只作用于单匹配，退化成恒等（1 进 1 出），不再产生 210 集怪象。
- 播放/离线下载链路（`renderEp`、`collectSelectedEpisodes`、`全选`）遍历 `entry.channels`，行为不变、数据更纯净。

### 验证（静态）
- `eslint src/views/SubjectDetail.jsx`：0 error（仅 3 个与本改动无关的既有 `exhaustive-deps` 警告，位于 124/136/722 行）。
- `npm run build`：成功，`dist/assets/SubjectDetail-*.js` 约 21.57 kB（gzip 7.18 kB），`✓ built in 2.56s`。

### 运行时验证（2026-08-01 实测 · 影片《悬案》id=36624136 · `./build.sh run`）
- 前端 `[Detail][EPISODES-AGG]` 最终 `totalChannels=10`，`byChannel=` 各线路均 17 集：
  `liangzi:17, lzm3u8:17, feifan:17, ffm3u8:17, zuidam3u8:17, jsyun:17, jsm3u8:17, bfzym3u8:17, subyun:17, subm3u8:17`。
- 每个源 `rawChannels=mergedChannels`（2/2、1/1 等），`emptyTitle=0 nonHttpUrl=0`，**无任何 210 集噪声**。
- 前端 `api.getDetail` 仅发 **6 次**（量子/非凡/最大/极速/暴风/速博各 1 次），与「每源取 items[0]」完全吻合；豆瓣(`items=undefined`→无结果)、金鹰(`items=0`) 不发 detail。
- 后端逐源 `[EPISODES]` 与前端一致，全部 17 集干净；6 个有效源 avail 探测 `AVAILABILITY OK play=true down=true`。
- 前端 `[AVAIL] 可用性检查完成: 展示可用站源= 6 过滤失效站源= 0 源错误= 0 无结果= 2`：与「6 有效源 + 豆瓣/金鹰 0 结果」完全对应。
- **独立问题复确认**：豆瓣资源 `results=0`（后端 `caiji.dbzy5.com` 回 `bytes=57` 空响应）、金鹰资源网 `results=0`（后端 `jyzyapi.com` 回 `bytes=52` 空响应）—— 均属源站搜索接口返回空，与选集修复无关，建议另立任务排查。
