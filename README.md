# 追高减脂打卡 · 微信云开发全栈实战

一个用**原生微信小程序 + 云开发**实现的团队打卡工具：日历打卡、目标管理、身高体重成长曲线、队伍码组队共享。配套技术文章：《一个云函数搞定全栈：前端视角拆解微信云开发与云数据库》。

仓库已脱敏，可直接导入体验（默认本地存储模式）。

## 功能一览

- **日历打卡**：追高 / 减脂两类记录，含空腹、生理期、运动项目、备注
- **目标管理**：多人目标、目标日期、达成状态
- **成长曲线**：canvas 2d 手绘身高 / 体重折线图，BMI 与累计变化计算
- **队员管理**：成员档案、身高体重、微信身份绑定
- **队伍共享**：6 位队伍码加入，同队成员数据互通，服务端按 OPENID 校验权限

## 快速开始

### 方式一：本地存储模式（零配置）

1. 用微信开发者工具「导入项目」，选择本目录，AppID 选「测试号」（或 `touristappid`）。
2. 直接编译运行。`config.js` 中 `CLOUD_ENV_ID` 为空时自动走本地缓存，无需云环境。

> ⚠️ **测试号只能跑本地模式**。微信官方明确「测试号不支持云开发」——用测试号时云开发按钮是灰色的，点不动。要走下面的云开发模式，必须注册正式小程序、换真实 AppID。

### 方式二：云开发模式（多端同步）

1. 在微信开发者工具中开通云开发，拿到环境 ID。
2. 把 `config.js` 的 `CLOUD_ENV_ID` 填成你的环境 ID。
3. 在 `project.config.json` 中把 `appid` 改成你自己的小程序 AppID。
4. 右键 `cloudfunctions/checkin` → 「上传并部署：云端安装依赖」。
5. 在云开发控制台建好集合（也可调用 `action: init` 自动建），重新编译即可。

> 首次部署后可在云函数测试里调用 `{"action":"init"}` 一键创建 5 个集合并迁移历史数据。

## 目录结构

```
checkin-cloud-starter/
├── app.js                    # 云开发初始化 + 队伍就绪预热
├── app.json                  # 页面路由 + tabBar
├── config.js                 # 环境 ID / 业务字典（脱敏）
├── pages/
│   ├── home/                 # 入口页
│   └── checkin/
│       ├── calendar/         # 打卡日历
│       ├── record/           # 新增 / 编辑打卡
│       ├── goals/            # 目标列表
│       ├── goal-edit/        # 目标编辑
│       ├── members/          # 队员管理 / 组队码
│       ├── member-edit/      # 成员档案
│       └── growth/           # 成长曲线（canvas 2d）
├── utils/
│   ├── api.js                # 数据层统一入口（双模开关）
│   ├── cloud.js              # 云函数数据层（自动带 teamId）
│   ├── local.js              # 本地存储数据层（接口对齐）
│   └── date.js               # 日期 / 周 / 年龄工具
├── cloudfunctions/
│   └── checkin/
│       ├── index.js          # 单云函数 + action 路由（全栈核心）
│       └── package.json
└── images/
```

## 核心设计

### 1. 双模数据层：`config.CLOUD_ENV_ID` 一行切换

页面只依赖 `utils/api.js`，由它决定走 `cloud.js` 还是 `local.js`。两套适配器**方法名和异步签名完全一致**，页面不感知存储差异。未配云环境也能跑通全流程，方便演示和本地调试。

### 2. 单云函数 + action 路由

所有读写收敛到一个云函数 `checkin`，用 `event.action` 分发到 23 个 handler：

```js
const routes = {
  'team.ensure': ensureTeam,
  'team.joinByCode': joinByCode,
  'member.list': listMembers,
  'record.add': addRecord,
  'goal.save': saveGoal,
  'measurement.list': listMeasurements,
  // ...
};
exports.main = async (event) => {
  const handler = routes[event.action];
  if (!handler) return { ok: false, message: '未知操作' };
  try {
    return { ok: true, data: await handler(event.data || {}, cloud.getWXContext()) };
  } catch (e) {
    return { ok: false, message: e.message || '服务异常' };
  }
};
```

好处：云函数数量少、部署简单、冷启动集中、公共逻辑（权限、校验、统一返回体）只写一次。

### 3. 队伍模型与服务端权限

数据按队伍隔离，集合统一 `checkin_` 前缀：

| 集合 | 说明 |
|------|------|
| `checkin_teams` | 队伍、成员 OPENID 列表、6 位队伍码 |
| `checkin_members` | 成员档案（姓名、生日、身高体重、绑定 OPENID） |
| `checkin_records` | 打卡记录 |
| `checkin_goals` | 目标 |
| `checkin_measurements` | 身高体重测量（成长曲线数据源） |

引入队伍概念后，所有业务 handler 开头都调用 `requireTeam(openid, teamId)`：先查「该 OPENID 是否在此队伍成员列表中」，不通过直接抛错。**前端传来的 teamId 不能被信任**，真正的权限边界在云函数里；客户端即使篡改缓存，也读不到别队数据。

### 4. 队伍码组队与并发去重

- 6 位队伍码，字符表剔除易混淆的 `0/O/1/I`，生成时查重。
- 加入队伍时把调用者 OPENID `addToSet` 进成员列表，并把历史无 teamId 的数据回填到新队伍。
- 前端 `ensureTeam()` 用模块级 `teamPromise` 去重：首屏多个页面同时触发时只发一次云函数调用，避免重复建队。

### 5. 数据自愈：建集合 / 迁移 / 去重 / 修复

云函数内置运维型 action（`init` 需谨慎在生产使用）：

| action | 作用 |
|--------|------|
| `init` | 自动创建 5 个集合，并把旧的无前缀集合数据按 `_id` 幂等迁移 |
| `data.resetAndMigrate` | 带 `confirm: RESET` 二次确认，清空新集合后从旧集合重迁 |
| `data.dedupe` | 带 `confirm: DEDUPE`，按业务字段签名去重，可指定单个集合分批跑 |
| `data.repairMemberIds` | 按姓名把记录里的 `memberId` 重新指向当前成员，修复颜色映射 |

这是真实项目迭代留下的"生存技能"——集合不存在、迁移中断、重复数据、ID 漂移，都可以在云函数里自愈，不必手动进控制台。

> ⚠️ **生产环境安全提示**：以上运维 action 与本例为教学完整而保留在 `routes` 中，`confirm` 口令只是防误触、**不是鉴权**，且这些 handler 没有 OPENID 白名单校验。其中 `data.resetAndMigrate` 会清空全部业务集合，破坏性极强。正式发布前请从 `routes` 移除这些 action，或拆成独立的管理云函数仅从控制台调用，并加 OPENID 白名单 + 操作日志。

## 踩过的坑

按踩坑顺序记，分「配置 / 部署」和「代码 / 兼容」两类。图文版见配套文章第三块。

### 配置与部署（最容易卡人的）

- **坑1 · 新建项目时「微信云开发」是灰的，点不动**：填了真实 AppID 也可能选不了。官方给的原因按顺序排查：① 用了测试号（`touristappid` 也不行）；② 授权了第三方服务商使用云开发，去公众平台 → 设置 → 第三方设置解绑；③ 当前微信不是小程序管理员 / 开发者，让管理员把你加进项目；④ 公众号账号本身不能开云开发，只能通过环境共享用小程序环境。**解法**：先选「不使用云服务」把项目建起来，再进工具顶部点「云开发」开通，两条路都能到同一个地方。
- **坑2 · 云函数写好不等于能用，必须部署**：右键 `cloudfunctions/checkin` → 「上传并部署：云端安装依赖」，确认所属环境选对，等控制台状态变成「已部署」再调用——部署中调用会失败。类比：写完 `utils/xxx.js` 不等于上线，还得 `npm run deploy`。
- **坑3 · 云函数测试报错，先查环境和部署**：`cloud function not found` / 环境类错误，按顺序查两样——① 云开发是否开通、`app.js` 的 `env` 是否填对；② 云函数是否已部署且状态是「已部署」（不是「部署中」或空白）。最后才怀疑代码逻辑。我踩过改完代码直接点「本地调试」、忘了重新上传的坑，重新部署后立刻好了。
- **坑4 · 云数据库数据没展示**：① 集合建了没（没建就调 `init` action 或手动建）；② 集合名和代码里的 `checkin_records` 是否一字不差；③ 控制台右上角环境是否和代码 `env` 一致——我踩过"代码连 A 环境、数据建在 B 环境"，两边都有数据但查不到；④ 读权限是否是「仅创建者可读写」，调试时先设「所有用户可读」，定位后再收紧；⑤ `where` 里的 `teamId` 是否是当前队伍的，队伍没建或为空自然查不到。多数情况都是**环境、集合名、权限**三处对不上。

> 只想先体验功能、不碰云开发：把 `config.js` 的 `CLOUD_ENV_ID` 留空走本地模式，测试号也能跑通全部页面。

### 代码与兼容

- **iOS 日期解析**：`new Date('2027-01-01')` 在部分 iOS 版本解析异常，统一改用 `parseDateStr` 按 `-` 拆分构造。
- **北京时间**：云函数里用 `Date.now() + 8 * 3600 * 1000` 再 `toISOString().slice(0,10)` 取当天，避免 UTC 时区导致的跨日错位。
- **局部更新**：成长曲线保存只传 `height/weight`，云函数做 patch 合并而非整文档覆盖，否则会丢掉姓名等字段。
- **canvas 挂载时机**：`wx:if` 的 canvas 在 `setData` 回调里可能还没挂载，查询节点失败时延迟 150ms 重试一次。
- **云函数超时**：批量数据操作拆成单集合处理，避免 3 秒超时。

## 相关

- 技术文章：《一个云函数搞定全栈：前端视角拆解微信云开发与云数据库》（掘金，链接待补）
- 作者：大琴 · AI 全栈自由

## License

MIT
