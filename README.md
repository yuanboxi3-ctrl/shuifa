# 水法通 · 水利依法行政知识竞赛学习 App

专为 **水利普法大赛“水利依法行政知识竞赛”** 打造的离线优先 Android 学习应用（APK）。基于项目根目录现有的 **44 部法规 `.docx` 原件（5,160 条法条、约 64.9 万字）** 自动编译，手机安装后**零联网即可全量查阅、秒搜、刷题、模拟考与挖空背诵**。

## 核心功能

- **法库精读与全库秒搜**
  - 按 **水利核心法规 / 水利部门规章 / 通用行政与综合法 / 党内法规 / 两大法典** 5 大类组织，标出 9 部 `2026新修` 法规；
  - 支持 5,160 条原文跨库关键词检索并一键定位跳转；
  - 精读器内置编/章/节目录抽屉、考点自动高亮（期限/罚款/比例、应当/不得、主管机关）、日间清蓝 / 护眼米纸 / 夜间深色三套主题、字号行距调节、收藏与笔记；
  - 预留 **第 45 项补充资料** 导入入口（支持 TXT/MD 格式，如《习近平法治思想学习纲要（2025年版）》）。
- **刷题与全真模拟竞赛**
  - 内置 **1,705 道 100% 原文溯源题目**（单选 692、多选 222、判断 791），零幻觉，每题可一键跳回原法条；
  - 默认模拟考：**60 分钟 50 题（单选 25 / 多选 15 / 判断 10）**，支持自定义题量、时长与 5 大类抽题权重；
  - 自动错题本：**连续答对 2 次自动移出**。
- **高频考点挖空背诵（SM-2 间隔重复）**
  - 内置 **2,029 张挖空记忆卡**，点击遮罩逐项揭晓，按“不记得 / 模糊 / 掌握”智能排期下次复习。
- **三轨题库与可选 AI 助手**
  - 支持导入外部 `.xlsx` / `.csv` / `.json` 题库（App 内可一键下载标准模板）；
  - 可选配置 DeepSeek / 通义千问 / 硅基流动 / 任意 OpenAI 兼容 API（Key 仅保存在手机本地），针对任意法条或错题实时深度解析或现场出题；
  - **100% 本地 IndexedDB 存储** + 一键导出/导入 JSON 全量学习备份。

## 目录结构

```text
├── *.docx                                 # 44 份原始法规文档（保持不动）
├── .github/workflows/build-android.yml    # GitHub Actions 云端自动构建 APK
└── app/
    ├── scripts/
    │   ├── catalog_config.py              # 5 大分类与 2026 新修元数据配置
    │   └── build_data.py                  # DOCX 解析、离线题库与挖空卡生成脚本
    ├── public/data/                       # 离线编译后的 JSON 数据包（约 7.7MB）
    ├── src/                               # React + TypeScript + Tailwind 移动端代码
    └── android/                           # Capacitor Android 工程
```

## 本地开发与手机预览

```powershell
cd app
python scripts/build_data.py --verify   # 如更新了根目录 .docx 可重新编译数据
npm.cmd test                            # 运行单元测试
npm.cmd run dev                         # 启动本地预览（浏览器手机模式 F12 -> 390×844）
```

## 云端自动打包 Android APK（无需本机安装 Android Studio）

1. 在 GitHub 新建一个私有或公开仓库，将本目录推送到 `main` 分支：
   ```powershell
   git init
   git add .
   git commit -m "init shuifatong android app"
   git branch -M main
   git remote add origin https://github.com/你的用户名/shuifatong.git
   git push -u origin main
   ```
2. 打开 GitHub 仓库的 **Actions** 标签页，等待 **`Build Android APK`** 运行完成（首次约 3~5 分钟）。
3. 点击该次运行记录，在底部 **Artifacts** 中下载 **`shuifatong-android-apk`**，解压即可获得 **`shuifatong-android.apk`**，发送到安卓手机直接安装。

> **关于覆盖升级不丢进度**：未配置签名 Secret 时，GitHub Actions 默认生成可安装的 Debug APK；如需后续版本直接覆盖升级而不卸载，可在仓库 **Settings → Secrets and variables → Actions** 中配置 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD` 四个 Secret，工作流会自动切换到 Release 固定签名构建。另外随时可在 App 的 **“我的 → 导出备份 JSON”** 中备份全部学习进度。

## iPhone（iOS）安装使用指南（GitHub Pages + 离线 PWA）

1. 在 GitHub 仓库打开 **Settings → Pages → Build and deployment → Source**，选择 **`GitHub Actions`**（仅需设置一次）。
2. 等待 **Actions → `Deploy iOS PWA to GitHub Pages`** 变绿后，用 iPhone **Safari** 打开：
   `https://yuanboxi3-ctrl.github.io/shuifa/`
3. 点 Safari 底部 **「分享」按钮 →「添加到主屏幕」**，桌面即生成独立 **「水法通」** 图标，全屏运行无地址栏。
4. 首次打开后，可进入 **「我的 → 离线缓存与桌面安装 → 一键缓存全部离线法库」**，缓存完成后地铁/飞行模式均可 **100% 离线使用**。

## 外部题库导入格式（JSON / Excel / CSV）

Excel 或 CSV 第一行使用以下表头即可（中英文均支持）：

| 题型 | 题干 | 选项A | 选项B | 选项C | 选项D | 答案 | 解析 | 所属法规 | 条号 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 单选 | 题目正文 | 选项1 | 选项2 | 选项3 | 选项4 | A | 法条依据 | 水法 | 第三条 |
| 多选 | 题目正文 | 选项1 | 选项2 | 选项3 | 选项4 | ABCD | 法条依据 | 行政处罚法 | 第九条 |
| 判断 | 题目正文 | 正确 | 错误 | | | A | 可填 A/B 或 正确/错误 | 水法 | 第四条 |
