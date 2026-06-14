# Tita H5 - 视频聚合播放

基于 Vue 3 + Vite + Spring Boot 3.4.1 的视频聚合应用

## 项目结构

```
├── h5app/          # Spring Boot 后端 (API服务)
│   ├── .editorconfig
│   ├── .env.sample
│   ├── .gitattributes
│   ├── src/main/java/so/tita/
│   │   ├── Application.java              # Spring Boot 主入口
│   │   ├── SeedData.java                 # 直播频道数据初始化
│   │   ├── config/
│   │   │   └── DatabaseInitializer.java  # 数据库表初始化 (CommandLineRunner)
│   │   ├── controller/
│   │   │   └── ApiController.java        # REST API 控制器
│   │   └── service/
│   │       ├── DataService.java          # 数据访问服务
│   │       └── SiteSourceService.java    # 站源规则解析服务 (CSS/XPath)
│   ├── src/main/resources/
│   │   ├── application.properties        # 主配置
│   │   ├── application-dev.properties    # 开发环境
│   │   └── application-release.properties # 生产环境
│   └── pom.xml
├── web/            # Vue 3 前端
│   ├── src/
│   │   ├── api/          # API调用封装
│   │   ├── router/       # Vue Router
│   │   ├── views/        # 页面组件
│   │   ├── components/   # 通用组件
│   │   ├── App.vue       # 根组件
│   │   ├── main.js       # 入口
│   │   └── style.css     # 全局样式
│   ├── vite.config.js    # Vite配置 (代理到 :8899)
│   └── package.json
└── other/          # APK原始文件
```

## 启动方式

### 1. 启动 Spring Boot 后端

```bash
cd h5app
./mvnw spring-boot:run         # 开发模式 (调试日志)
# 或
mvn clean package -q
java -jar target/tita-h5-1.0.0.jar  # 生产模式
```

### 2. 启动 Vue 前端

```bash
cd web
npm install                # 首次安装依赖
npm run dev                # 启动开发服务器 :3000
```

前端会自动代理 `/api` 请求到后端 `http://localhost:8899`

### 3. 初始化直播频道数据

```bash
cd h5app
java -jar target/tita-h5-1.0.0.jar --spring.profiles.active=dev
# 或直接运行 SeedData
java -cp target/tita-h5-1.0.0.jar so.tita.SeedData
```

## 功能

- 直播频道 (央视 + 卫视)
- 站源搜索/详情/播放 (CSS/XPath规则解析)
- DPlayer播放 (M3U8/MP4/FLV)
- 历史记录 & 收藏
- 站源导入/导出管理

## API接口

| 接口 | 方法 | 说明 |
|------|------|------|
| `/api/search` | POST | 搜索视频 |
| `/api/detail` | POST | 获取详情 |
| `/api/play` | POST | 获取播放地址 |
| `/api/sources` | GET/POST | 站源管理 |
| `/api/history` | GET/POST | 播放历史 |
| `/api/favorites` | GET/POST | 收藏管理 |
| `/api/live` | GET | 直播频道 |

## 运维端点 (Actuator)

| 端点 | 说明 |
|------|------|
| `/actuator/health` | 健康检查 |
| `/actuator/info` | 应用信息 |
| `/actuator/metrics` | 应用指标 |
