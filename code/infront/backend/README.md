# 农业仓储本地后台 MVP

## 运行

```powershell
cd backend
$env:AGRI_DATA_DIR = "$PWD\data"
$env:AUTH_SECRET = "请替换为本地随机字符串"
npm start
```

默认端口：`8787`。服务监听 `0.0.0.0`，电脑本机可用 `http://127.0.0.1:8787`，同一 Wi-Fi 的真机使用电脑局域网地址，例如 `http://192.168.2.65:8787`。

种子账号仅用于本地开发：`admin/admin123`、`manager/manager123`、`farmer/farmer123`、`buyer/buyer123`。上线前必须修改密码并替换 `AUTH_SECRET`。

## 导入 Excel

Excel 导入会按 `名称 + 规格 + 单位 + 地区 + 城市 + 价格日期` 做新增或更新，导入记录默认进入 `pending` 审核状态。零售价使用 `零售指导价(元/kg)` 列；没有零售价的行会被跳过。

```powershell
npm run import -- --file "C:\Users\Lenovo\Downloads\东北蔬菜价格表.xlsx" --region 东北 --city 沈阳 --price-date 2026-10-03
```

如果同一文件需要录入大连价格，应使用 `--city 大连` 再导入一次，避免覆盖沈阳记录。

## 导出 Excel

数据库修改或审核后，可导出带有城市、来源和审核状态的工作簿：

```powershell
npm run export -- outputs\东北蔬菜价格表-后台导出.xlsx
```

## API 约定

- `POST /api/auth/login`：登录并取得 Bearer Token
- `POST /api/auth/register`：自助创建后端账号，固定为农户角色；每来源地址每分钟最多 5 次，全局每分钟最多 20 次。App 会先核对本地密码，再由用户在设置页明确发起创建。园区负责人和管理员权限需后台授权。
- `GET /api/prices?city=沈阳&review_status=approved`：读取已审核零售价
- `POST /api/import/excel`：本机 Excel 路径导入/更新
- `GET/POST/PATCH/DELETE /api/plots`、`/api/teams`、`/api/aid-records`：业务数据管理
- `POST /api/{resource}/{id}/review`：`{"action":"approve"}` 或 `{"action":"reject","note":"原因"}`
- `POST /api/payouts`：微信支付配置完成前返回未配置，不会执行真实扣款


## DeepSeek 农技问答

已接入 `POST /api/ai/chat`。本机密钥放在未跟踪的 `.env`，空模板为 `.env.example`；运行 `npm start` 自动读取配置。模型版本 DeepSeek-V4.1-Flash 使用 API 标识 `deepseek-flash`。详情见 `../../android-agri/docs/ai-chat-api.md`。

测试：`npm run test:chat`。接口必须登录且具备 `detect` 权限，限制请求长度、并发、频率、每日次数与输出 tokens。真实模型的错误正文不会返回客户端或打印日志。计数为单实例内存状态，重启会重置；正式部署需要共享限额、平台预算与更换演示账号密码。
