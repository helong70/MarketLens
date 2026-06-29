# 股票曲线对比

一个轻量的 Node + 静态前端示例：Node 脚本先把行情拉到本地 JSON，前端页面只读取 JSON，用 Canvas 绘制多条股票曲线并支持交互。

## 使用

```bash
npm run fetch
npm run serve
```

打开 <http://localhost:5173>。

Windows 下也可以直接运行：

```powershell
.\start.ps1
```

脚本会复用已有数据和服务，并自动打开浏览器。需要强制刷新行情数据时：

```powershell
.\start.ps1 -RefreshData
```

## 构建 Android APK

首次已安装好 JDK 17、Android SDK command line tools 和 Gradle。之后重新构建 debug APK：

```powershell
.\build-apk.ps1
```

输出文件：

```text
android\app\build\outputs\apk\debug\app-debug.apk
```

默认会抓取上证指数、沪深 300、科创指数、纳斯达克 100、标普 500、日经指数、东证指数的最大可用历史日线数据，并写入：

```text
public/data/stocks.json
```

同时会覆盖写入一份到 NVMe 默认路径：

```text
D:\nvme\index_compare\stocks.json
```

可以通过参数或环境变量改路径：

```bash
node scripts/fetch-data.mjs --nvme-out=D:\your\nvme\stocks.json
```

```powershell
$env:NVME_DATA_FILE="D:\your\nvme\stocks.json"
npm run fetch
```

不需要写 NVMe 副本时：

```bash
node scripts/fetch-data.mjs --no-nvme
```

默认股票/指数列表在：

```text
config.symbols.json
```

可以直接编辑其中的 `symbol` 和显示名 `name`。也可以运行时指定其它配置文件：

```bash
node scripts/fetch-data.mjs --config=./my-symbols.json
```

## 换股票或周期

```bash
node scripts/fetch-data.mjs AAPL MSFT TSLA --range=6mo --interval=1d
node scripts/fetch-data.mjs 600519.SS 000001.SS 0700.HK --range=2y --interval=1wk
node scripts/fetch-data.mjs AAPL MSFT NVDA --start=2010-01-01 --end=2026-06-29 --interval=1d
```

也可以用环境变量：

```bash
SYMBOLS=AAPL,MSFT,NVDA npm run fetch
```

常见 Yahoo Finance 代码后缀：

- 美股：`AAPL`、`MSFT`
- 上证：`600519.SS`
- 深证：`000001.SZ`
- 港股：`0700.HK`
- 指数：`000001.SS`、`000300.SS`、`588000.SS`、`^NDX`、`^GSPC`、`^N225`、`TOPIX100.T`

说明：Yahoo Finance 当前对部分指数本体的历史数据支持不完整，所以默认科创指数使用 `588000.SS`（科创 50 ETF）作为替代曲线，默认东证指数使用 `TOPIX100.T`。如果要严格使用完整指数本体，需要换成支持这些指数的数据源。

恒生科技默认使用 `3032.HK`（Hang Seng TECH Index ETF），因为 Yahoo 的 `HSTECH.HK` 指数本体在历史日线接口中只返回极少数据点。

说明：脚本默认是 `--range=max --interval=1d`。为了避免 Yahoo 在 `range=max` 下返回压缩后的稀疏历史点，脚本会自动改用 `1900-01-01` 到今天的显式日期区间来拉取日线。

## 前端交互

- 左侧勾选或隐藏曲线
- 指定开始日期绘制
- 时间单位切换：日 / 周 / 月 / 年
- 视图切换：涨跌幅对比 / 收盘价
- 鼠标滚轮缩放时间轴
- 按住拖拽平移时间轴
- 鼠标悬浮查看同一天多只股票的数值

如果开始日期早于某只股票的首个可用交易日，该股票会从自己的首个可用交易日开始绘制，并在单独图表标题下方提示。
