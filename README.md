# 行李智查（Baggage Smart Search）

面向机场行李系统运维的**图纸点位检索与标注工具**，支持电脑端浏览器、手机浏览器、局域网多人同步以及 Android 离线 APK 使用。

内置 **8 张楼层/总览图纸**、**8,646 个设备点位**、**8,618 条设备台账参数** 与 **96 个分队责任区** 映射，开箱即可搜索定位。

## 核心功能

- **多楼层图纸浏览**：支持 `4层 / 3层 / 2层 / 1层 / B1层 / 3层开包间 / 2D总览 / 3D总览` 快速切换，鼠标滚轮/双指缩放、拖拽平移，按 `F` 一键适配视口。
- **点位与电柜检索**：按点位编号、备注或电柜编号搜索，自动跨楼层跳转并高亮聚焦；支持电柜编号自动关联到对应输送机点位。
- **批量高亮定位**：一次性输入多个点位（支持顿号 `、` 或逗号 `,` 分隔），按楼层和空间相邻顺序自动排列，并可控制是否统一显示编号标签。
- **PLC 分组与责任区识别**：按点位前 4 位自动归类 PLC 分组，支持自定义分组别名、拖拽排序，并按分队责任区着色展示。
- **设备参数台账联动**：选中任意点位即可查看设备名称、规格型号、尺寸、速度、电机功率、标称电流、制动、变频/软启、皮带类型及所属责任分队/区域。
- **标注编辑与质检（电脑端）**：
  - 支持单个标点、按清单队列批量补标（自动跳过已有编号，标出清单外点位）、拖拽微调位置。
  - 支持跨图层重复点位一键检查，可直接保留指定图层点位并清理其余重复项。
  - 支持 `Ctrl+Z` / `Cmd+Z` 撤销（最多 25 步）、JSON 导入/导出，以及浏览器自动备份文件写入。

## 快速上手

### 电脑端使用

1. **搜索定位**：在左上角搜索框输入设备编号（如 `3102.23.10`）、备注关键词或电柜编号，回车或点击结果即可跳转。
2. **批量高亮**：在左侧「批量高亮点位」输入多个编号，点击「批量高亮」（或按 `Ctrl+Enter`），系统会按楼层和邻近位置排序并依次定位。
3. **筛选 PLC**：点击右侧小地图中的 PLC 分组即可只显示该分组点位；点击左侧「清除筛选」恢复。
4. **添加与编辑点位**：
   - 点击「添加点位」（快捷键 `2`），在图纸上点击即可打点；按 `1` 切回拖拽模式。
   - 选中点位后可在左下角修改编号、备注或删除（快捷键 `Delete`），拖动点位可微调坐标。
   - 勾选「显示设备清单」可在选中点位时弹出完整设备参数卡片。
5. **常用快捷键**：
   - `1`：拖拽查看模式
   - `2`：添加点位模式
   - `F`：适应画布大小
   - `Esc`：取消当前选择/收起搜索结果
   - `Delete` / `Backspace`：删除当前选中点位
   - `Ctrl+Z` / `Cmd+Z`：撤回上一步操作

### 手机端 / Android APK 使用

- 顶部可快速搜索点位、切换楼层、筛选当前楼层的 PLC 分组并查看该分组下的所有点位。
- 双指缩放、单指拖动图纸；点击右上角「隐藏界面 / 显示界面」可全屏看图。
- 选中点位后底部自动显示所属分队、责任区域及核心设备参数。
- Android APK 已打包全部图纸与数据，**无需联网即可完整离线查询**。

## 本地运行与局域网同步

### 环境要求

- Node.js 18+（建议 Node.js 22）

### 启动步骤

```bash
npm install
npm start
```

默认监听 `4173` 端口，本机通过 `localhost:4173` 访问，同一局域网内的电脑或手机可直接通过宿主机局域网 IP 加 `:4173` 访问。

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | 监听地址 |
| `PORT` | `4173` | 监听端口 |
| `CLOUD_MODE` | 未启用 | 设为 `1` 时进入只读云端模式（禁用本地目录监听与覆盖写入） |

在本地服务模式下，所有点位编辑会自动持久化到浏览器 `IndexedDB` 并同步至服务端 `data/sync-data.json`。

## 数据维护脚本

当源图纸或 Excel 台账更新后，可运行以下命令重新生成前端数据：

```bash
# 重新渲染 pdf/ 目录下的楼层图纸为 JPG 并更新 assets/floors/manifest.json
npm run render:pdfs

# 将全量同步数据拆分为按楼层懒加载的分片与搜索索引
npm run build:points

# 从设备总清单 Excel 生成紧凑版 data/device-info.json（v2 列式格式）
npm run build:device-info

# 生成电柜-输送机关联映射 data/reference-points.json
npm run build:references

# 生成分队责任区映射 data/responsibility-zones.json
npm run build:responsibility
```

## 部署与 Android APK 打包

### 云端部署（Render）

仓库根目录已提供 `render.yaml`，直接连接 GitHub 仓库即可部署为只读在线服务（默认开启 `CLOUD_MODE=1` 与 gzip 响应压缩）。

### 自动构建 Android APK（GitHub Actions）

仓库已配置 `.github/workflows/android-apk.yml`，每次推送到 `main` 分支或手动触发工作流时会自动打包调试版 APK，可在 GitHub Actions 页面的 Artifacts 中下载 `baggage-smart-search-debug-apk`。

### 本机构建 Android APK

```bash
# 仅同步精简后的前端资源到 android 工程
npm run android:sync

# 在 Android Studio 中打开工程
npm run android:open

# Windows 本机直接打包 Debug APK
npm run android:apk
```

打包脚本 `scripts/build-android-web.mjs` 会自动排除重复的全量备份和无关资源，仅打包运行必需的 JPG 图纸、分片点位与压缩台账，控制 APK 体积。

## 目录结构

```text
.
├── index.html                    # 主页面入口
├── app.js                        # 前端核心交互、IndexedDB 存储与离线查询逻辑
├── styles.css                    # 桌面端与移动端响应式样式
├── server.mjs                    # Node.js 静态托管（白名单 + gzip）与数据同步服务
├── assets/floors/                # 楼层 JPG 图纸与 manifest.json
├── data/                         # 点位分片、搜索索引、设备参数、电柜映射与责任区数据
├── pdf/                          # 原始楼层工程 PDF（用于重新渲染图纸）
├── scripts/                      # 图纸渲染、数据构建与 Android 打包脚本
├── android/                      # Capacitor Android 工程
├── render.yaml                   # Render 云端部署配置
└── .github/workflows/            # Android APK 自动构建工作流
```
