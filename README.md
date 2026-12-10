# 油价窗口

公开版在 GitHub Pages 上运行。GitHub Actions 每小时第 17 分钟采集油价、航煤和汇率，构建静态网页及 `quotes.json`。网页的刷新按钮读取最新发布的行情快照。采集时间以北京时间显示。

广东汽油价格、航司附加费和调休日历沿用原站点维护的数据。构建时同步原站点的公开基准和日历。采集或同步失败时，发布任务保留上一次成功部署的站点。

## 部署

在公开仓库的 Settings → Pages，把 Build and deployment 的 Source 设为 GitHub Actions。在 Actions 发起一次 Publish fuel price window，成功后即可打开 Pages 给出的公开地址。

本地构建使用 Node.js 22 或更新版本，运行 `node build.mjs`，用静态 HTTP 服务器预览 `dist/`。
