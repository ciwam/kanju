# 会员管理系统 (Salon Member)

基于 Spring Boot + Vue 3 的美发沙龙会员管理系统，涵盖收银开单、会员管理、储值充值、员工管理、数据备份、系统监控等核心功能。

## 技术栈

| 层级 | 技术 |
|------|------|
| 后端 | Java 17, Spring Boot 3.2, MyBatis-Plus 3.5, SQLite |
| 前端 | Vue 3, Vite, Pinia, Vue Router, shadcn-vue, Tailwind CSS |
| 图表 | ECharts 6 |
| 认证 | JWT (jjwt 0.12) + 服务器实例绑定 |
| 密码 | PBKDF2WithHmacSHA256（兼容旧 MD5 自动升级） |
| 加密通信 | ECDH P-256 + AES-256-GCM（握手后全链路加密） |
| 监控 | Spring Boot Actuator + JVM/线程/HTTP/SQL 自定义仪表板 |
| 备份 | 本地 Gzip + AES-256-CBC 加密 + S3 远程上传 |
| 工具 | Hutool 5.8, Lombok |
| 构建 | Maven, 前端嵌入 JAR 单文件部署 |

## 快速启动

### 环境变量

生产环境必须配置以下环境变量：

```bash
# JWT 密钥（必填，无默认值）
export APP_JWT_SECRET="your-random-secret-string"

# 备份加密密钥（启用加密备份时必填）
export BACKUP_ENCRYPTION_KEY="your-backup-encryption-key"
```

可选的额外配置见 `.env.sample`。

### 构建与运行

```bash
# 1. 构建前端
cd frontend
npm install
npm run build
cd ..

# 2. 打包（前端 dist 自动复制到 JAR）
mvn package -DskipTests

# 3. 运行
java -jar target/salon-member.jar

# 4. 访问 http://localhost:28080
# 默认账号: boss / 123456（首次登录需修改密码）
```

### 开发模式

```bash
# 后端（端口 28080，使用 salon-dev.db）
mvn spring-boot:run

# 前端（端口 3000，Vite 代理到 28080）
cd frontend && npm run dev
```

## 项目结构

```
salon_member/
├── pom.xml
├── src/main/java/com/salon/member/
│   ├── SalonMemberApplication.java      # 启动类（@EnableScheduling）
│   ├── annotation/
│   │   ├── LogOperation.java            # 操作日志注解
│   │   └── RequireRole.java             # 角色权限注解
│   ├── aspect/
│   │   ├── LogOperationAspect.java      # 操作日志 AOP
│   │   └── RoleAuthorizationAspect.java # 角色校验 AOP
│   ├── config/
│   │   ├── CryptoConfig.java            # RSA/ECDH/AES 加密配置
│   │   ├── CryptoFilter.java            # API 请求/响应加解密过滤器
│   │   ├── GlobalExceptionHandler.java  # 统一异常处理
│   │   ├── JacksonConfig.java           # JSON 序列化配置
│   │   ├── LogCleanupScheduler.java     # 日志定时清理
│   │   ├── MybatisPlusConfig.java       # MyBatis-Plus 分页插件
│   │   ├── PasswordMigrationRunner.java # 启动时 MD5→PBKDF2 迁移检测
│   │   ├── SqlMetricsInterceptor.java   # SQL 耗时拦截器
│   │   ├── SyncScheduler.java           # 本地+远程备份定时任务
│   │   └── WebConfig.java               # CORS + 拦截器配置
│   ├── controller/
│   │   ├── AuthController.java          # 登录/登出/修改密码
│   │   ├── CaptchaController.java       # 图形验证码
│   │   ├── ConfigController.java        # 系统配置读写
│   │   ├── CryptoController.java        # 握手/公钥分发
│   │   ├── MemberController.java        # 会员 CRUD + 充值/余额
│   │   ├── MonitoringController.java    # 服务器监控仪表板
│   │   ├── OrderController.java         # 订单/支付/退款/反结账
│   │   ├── ProjectController.java       # 服务项目管理
│   │   ├── StaffController.java         # 员工管理/重置密码/锁定
│   │   └── SyncController.java          # 备份/同步管理
│   ├── dto/                             # 请求/响应 DTO
│   ├── entity/                          # 实体类（Member, Order, Staff 等）
│   ├── mapper/                          # MyBatis-Plus Mapper 接口
│   ├── security/
│   │   ├── AuthInterceptor.java         # JWT 认证拦截器
│   │   ├── CryptoManager.java           # 加密会话管理（30分钟过期）
│   │   ├── JwtUtil.java                 # JWT 签发/校验
│   │   ├── PasswordUtil.java            # PBKDF2 密码哈希/校验
│   │   └── PasswordValidator.java       # 密码强度校验
│   └── service/
│       ├── EmailService.java            # 告警邮件发送
│       └── SyncService.java             # 备份/同步核心逻辑
├── src/main/resources/
│   ├── application.yml                  # 主配置
│   ├── application-dev.yml              # 开发配置（always init）
│   ├── application-release.yml          # 生产配置
│   └── db/schema.sql                    # DDL + 初始数据（12 张表）
└── frontend/
    └── src/
        ├── api/                         # axios 封装 + 加密通信拦截
        ├── components/                  # DataTable, StatCard, UI 组件库
        ├── lib/
        │   ├── crypto.js                # 前端 ECDH + AES-256-GCM 实现
        │   └── theme.js                 # 主题配置（加密存储）
        ├── router/                      # 路由守卫（Hash 模式）
        ├── store/                       # Pinia 认证状态
        └── views/
            ├── Login.vue, Layout.vue, Home.vue
            ├── pos/Checkout.vue         # 收银台
            ├── member/                  # 会员列表 + 详情
            ├── order/OrderList.vue      # 订单管理
            ├── project/ProjectList.vue  # 服务项目
            ├── staff/StaffList.vue      # 员工管理
            ├── report/                  # 储值交易记录
            ├── log/LogList.vue          # 操作日志
            └── config/                  # 系统设置/监控/主题/安全
```

## 数据库

12 张表：`staff`, `member`, `member_asset`, `balance_transaction`, `project`, `order`, `order_item`, `order_payment`, `operation_log`, `app_config`, `backup_log`, `admin`。

- **dev**: `data/salon-dev.db`，每次启动重建表结构
- **release**: `data/salon.db`，首次启动建表

初始数据（首次启动自动插入）:

| 账号 | 角色 | 用户名 | 默认密码 | 备注 |
|------|------|--------|----------|------|
| admin | 超管 | admin | 123456 | `admin` 表，非业务系统使用 |
| boss | 老板 | boss | 123456 | 首次登录强制修改密码 |

## 功能模块

### 认证与权限
- JWT 认证 + 服务器实例绑定（重启后旧 token 全部失效）
- 三角色：老板(boss) / 店长(manager) / 技师(technician)
- `@RequireRole` 注解细粒度权限控制
- 登录失败 5 次锁定 15 分钟

### 加密通信

系统实现三层加密体系：**RSA-OAEP** 保护登录密码 + 握手阶段，**ECDH P-256** 协商会话密钥，**AES-256-GCM** 加密日常 API 通信。

#### 登录密码加密

登录时密码通过 RSA-OAEP 加密传输，防止明文泄露：

```
前端                                    后端
  │   GET /api/public-key               │
  │ ◄─────── RSA 公钥 (SPKI) ────────   │
  │                                     │
  │   crypto.subtle.encrypt(            │
  │     { name: 'RSA-OAEP' },          │
  │     publicKey, "123456"            │
  │   )                                 │
  │                                     │
  │   POST /api/auth/login              │
  │   { encryptedPassword: "..." } ──►  │
  │                                     │  rsaDecrypt(Base64→bytes)
  │                                     │  → "123456"
```

- **算法**: RSA-OAEP（2048-bit）
- **哈希**: SHA-256（OAEP digest）
- **MGF**: MGF1-SHA-256
- **前端实现**: 浏览器原生 Web Crypto API（`crypto.subtle.encrypt`）或纯 JS BigInt 实现（`@noble/hashes`）
- **后端实现**: `Cipher.getInstance("RSA/ECB/OAEPPadding")` + 显式 `OAEPParameterSpec`
- **关键注意事项**: Java 的 `OAEPWithSHA-256AndMGF1Padding` 转换名默认 MGF1 摘要可能不是 SHA-256，必须通过 `OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA256, PSource.PSpecified.DEFAULT)` 显式指定，否则与浏览器 Web Crypto API 不兼容

#### 握手与会话加密

加密通信默认关闭（`api_encryption_enabled` 配置项），开启后非排除路径的 API 请求/响应均由 `CryptoFilter` 自动加解密。

**握手流程**（`/api/handshake`）：
1. 客户端生成 ECDH P-256 临时密钥对
2. 客户端用 RSA 公钥加密自己的 ECDH 公钥，发送给服务端
3. 服务端 RSA 解密 → 生成自己的 ECDH 临时密钥对 → ECDH 协商共享密钥
4. HKDF-SHA256 从共享密钥派生 AES-256 密钥
5. 服务端返回 sessionId + 服务端 ECDH 公钥
6. 客户端同样计算共享密钥 → HKDF 派生 AES 密钥

**通信加密**（CryptoFilter）：
- 请求体: `{ timestamp, nonce, payload }` → AES-256-GCM 加密 → `Content-Type: application/octet-stream`
- 响应体: AES-256-GCM 加密 → `application/octet-stream`
- 格式: `IV(12字节) + 密文 + Tag(16字节)`
- Nonce 防重放（服务端缓存 30 分钟）+ 时间戳校验（±5 分钟窗口）
- 会话 30 分钟过期，过期后自动重新握手

**排除路径**（不受加密影响）：
`/api/public-key`, `/api/handshake`, `/api/crypto/enabled`, `/api/auth/login`, `/api/captcha/generate`, `/api/config/public`

#### 算法参数速查

| 组件 | 算法 | 参数 |
|------|------|------|
| 登录密码 | RSA-OAEP | 2048-bit, SHA-256 digest, MGF1-SHA256, 空 label |
| 握手非对称 | RSA-OAEP | 同上（保护客户端 ECDH 公钥） |
| 密钥协商 | ECDH | secp256r1 (P-256) |
| 密钥派生 | HKDF | HmacSHA256, info="aes-session-key", 全零 salt |
| 通信对称 | AES-256-GCM | 12 字节随机 IV, 128-bit Tag |
| 防重放 | Nonce + Timestamp | Nonce 缓存 30 分钟, 时间戳 ±5 分钟 |
| 存储密码 | PBKDF2WithHmacSHA256 | 10000 迭代, 256 位盐值（兼容旧 MD5 自动升级） |
| 备份加密 | AES-256-CBC | PBKDF2 派生密钥, 随机 IV

### 收银开单
- 会员搜索 → 项目选择 → 组合支付（现金/微信/支付宝/银行卡/储值）
- 订单状态机：待支付 → 已支付 → 已退款/作废
- 反结账支持

### 会员管理
- 会员档案 CRUD + 拼音自动生成 + 手机号校验
- 储值充值 + 余额调整
- 储值交易记录 + CSV 导出

### 数据备份
- 本地：Gzip 压缩 + AES-256-CBC 加密（PBKDF2 派生密钥）
- 远程：S3 协议上传（七牛/阿里云/腾讯云），支持多提供商
- 完整性校验（SQLite integrity_check + SHA-256）
- 邮件告警

### 系统监控
- JVM 内存/GC/线程 + 操作系统 CPU/内存
- HTTP 请求 min/max/avg 耗时
- SQL 执行统计（慢查询 + 高频 SQL Top 10）
- 死锁检测

### 系统配置
- 密码策略（简单/中等/复杂）
- 验证码开关
- 加密通信开关
- S3 提供商配置
- 备份策略（频率/保留时间）
- 邮件告警配置
- 主题设置

## API 概览

| 路径 | 方法 | 认证 | 加密 | 说明 |
|------|------|------|------|------|
| `/api/auth/login` | POST | — | — | 登录 |
| `/api/auth/logout` | POST | JWT | ✓ | 登出 |
| `/api/auth/me` | POST | JWT | ✓ | 当前用户信息 |
| `/api/auth/change-password` | PUT | JWT | ✓ | 修改密码 |
| `/api/auth/force-change-password` | PUT | JWT | ✓ | 首次登录改密 |
| `/api/public-key` | GET | — | — | 获取 RSA 公钥 |
| `/api/handshake` | POST | — | — | ECDH 握手 |
| `/api/crypto/enabled` | POST | — | — | 查询加密状态 |
| `/api/members/list` | POST | JWT | ✓ | 会员列表 |
| `/api/members/{id}/balance` | POST | JWT+RBAC | ✓ | 充值 |
| `/api/orders/list` | POST | JWT | ✓ | 订单列表 |
| `/api/orders/{id}/pay` | POST | JWT | ✓ | 支付 |
| `/api/orders/{id}/refund` | POST | JWT+RBAC | ✓ | 退款 |
| `/api/staffs/list` | POST | JWT | ✓ | 员工列表 |
| `/api/config/get` | POST | JWT | ✓ | 读取系统配置 |
| `/api/config/public` | POST | — | — | 批量读取公开配置（无需认证） |
| `/api/monitoring/info` | POST | JWT | ✓ | 系统监控 |

> **加密**: 标注 ✓ 的接口在加密启用时自动由 CryptoFilter 处理加解密，客户端需先完成握手。

## 环境变量参考

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `APP_JWT_SECRET` | 随机生成 | JWT 签名密钥（生产必填） |
| `APP_JWT_EXPIRATION` | 86400000 | Token 有效期（毫秒） |
| `BACKUP_ENCRYPTION_KEY` | — | 备份文件加密密钥 |
| `APP_CORS_ORIGINS` | `http://localhost:*,http://127.0.0.1:*` | CORS 允许来源 |
| `APP_BACKUP_LOCAL_DIR` | `${user.dir}/data/backup` | 本地备份目录 |
| `APP_BACKUP_MIN_FREE_SPACE_GB` | 1 | 备份最低磁盘空间 |

参见 `.env.sample` 获取完整清单。
