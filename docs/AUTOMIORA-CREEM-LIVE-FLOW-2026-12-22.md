# Automiora 成交链路交接 · 2026-12-22

生产可以创建结账会话，D1 尚无成交。自动检查无法验证真实付款后的回调和交付。流量、费用及部署配置沿用本次交接记录，API、D1、R2 为当日复测。

## 一条命令复查

在仓库根目录使用 Node 22.12+ 运行 `node scripts/verify-creem-live-flow.mjs`。stdout 为 JSON，可追加 `--json <新文件路径>` 保存私有副本，已有文件不会覆盖。报告含未付款会话 URL 和账户标识，请勿公开。自动项失败退出 1，全部通过退出 0，注册状态 UNKNOWN 单列。

根目录被 Git 忽略的 .env 需有 CLOUDFLARE_ACCOUNT_ID 和 CLOUDFLARE_API_TOKEN（D1 查询、R2 列表权限）。OPS_API_TOKEN 依次取进程环境、项目 .env、`--token-file <路径>`。轮换时由获授权人员生成新随机值，通过 `wrangler secret put OPS_API_TOKEN --name automiora-api` 的交互输入，或 Cloudflare API `PUT /accounts/{account_id}/workers/scripts/automiora-api/secrets`（name 为 OPS_API_TOKEN、type 为 secret_text、text 从秘密存储读取）更新。同步本地 .env（权限 0600）及覆盖它的环境变量，重跑验证带凭据 200、匿名 401。不要把值放进命令行、日志或 Git。

每次仅创建一个生产 checkout，不访问托管付款链接，不付款。POST /v1/creem-live/checkouts 返回 200 和匹配商品及会话的 HTTPS Creem URL。用该 ID 请求 success 得到 202 和 “Payment is not complete yet.”。无签名 POST webhook 返回 401 Unauthorized.。GET /v1/ops/creem-live/summary 带 Bearer 返回 200、ok=true、mode=prod、totals=[]，匿名 401。Cloudflare 仅执行 SELECT 和对象列表查询。

## 数据口径

| 来源 | 币种 | 时间窗 | 结果 |
|---|---|---|---|
| GSC sc-domain:automiora.com，Web，America/Los_Angeles，dataState=final | — | 2026-09-23..2026-12-20 | 1066 展示、1 点击。/best-tools/ 独占 917 展示、0 点击、均位 11.9。排名 ≤10 的查询共 456 展示、0 点击 |
| GA4 Property 535475300，America/Los_Angeles | USD | 90d | 204 会话、199 用户、734 事件，跳出率 95.6%，平均停留 5.52s。asset_cta_click 5、consult_click 1、purchase 0、begin_checkout 0 |
| D1 automiora-site-prod | 按 currency，minor | 截至 12-22 全量 | creem_live_orders / creem_live_refunds / creem_live_events 各 0 行，无币种分组，实际交付 0 |
| 项目费用及 Creem 结算 | 未取得结算口径 | 截至 12-22 | 项目无付费支出。Creem 费率与已结算金额未取得，需主人查后台 |
| R2 automiora-site-assets-prod | — | 12-22 快照 | products/Automiora-SaaS-Demo-Planning-Kit-v1.zip 存在，85647 B，修改于 2026-12-06。仅验证对象元数据 |
| D1 automiora-site-test | USD minor | 截至 12-22 全量 | creem_test_orders 2、creem_test_events 6、creem_test_refunds 2。各 2 条完成回调（含 1 次重复），各仅 1 单，历史幂等验证成立。各付 100、全退 100、delivery_count=1、email_status=not_configured |

唯一购买入口 /planning-kit/ 的按钮只发 asset_cta_click，再跳到 Creem 托管页。当前 GA4 看不到 purchase。收入以生产 D1 订单为准，按币种汇总 orders、paid_minor、refunded_minor、deliveries，net_minor 为支付减退款，未扣手续费。事件数不等于订单数。沙箱只核对[历史验收](CREEM-TEST-MODE-HANDOFF-2026-12-04.md)后的台账，不重放回调。

## 生产配置与人工核实

交接基线 262924e，automiora-api 部署 a815b9f6-b68f-408d-9cde-3dbc33876d91（2026-12-21T00:40:29Z）。CREEM_LIVE_ENABLED=true，CREEM_LIVE_PRODUCT_ID=prod_1TLXNR4MKC6Xr3lRSoRHsi，CREEM_LIVE_R2_OBJECT_KEY 见上表，CREEM_LIVE_ASSET_SLUG=saas-demo-planning-kit，CREEM_LIVE_SUCCESS_URL=https://api.automiora.com/v1/creem-live/success 。[Worker](../workers/automiora-api/src/creem-live.ts) 在创建会话前校验 mode=prod、status=active、billing_type=onetime、USD 990 minor，200 表示校验通过。四个 secret 为 CREEM_LIVE_API_KEY、CREEM_LIVE_WEBHOOK_SECRET、OPS_API_TOKEN、TURNSTILE_SECRET_KEY。

1. 主人须在 Creem 后台确认 checkout.completed 和 refund.created 是否指向 https://api.automiora.com/v1/creem-live/webhook 。状态 **UNKNOWN**，401 只验证拒绝未签名请求。
2. 主人核对真实订单、退款、费率及已结算金额，排查可能未入账的支付。
3. 主人决定是否开启生产发货邮件。目前无 EMAIL_DELIVERY_PROVIDER / ASSET_FROM_EMAIL，买家只能从支付成功页取得下载链接。

## 索引与发现

GSC sitemaps API 报 submitted=14、indexed=0。生产 22 个可访问公开页中 sitemap.xml 只列 14 条，漏掉可索引的 /prompt-pack/、/audit/、/comparison-worksheet/、/workflow-checklist/。四个 /ready/ 变体为 noindex，应继续排除。

/planning-kit/ 的 URL Inspection 为 NEUTRAL、Discovered - currently not indexed，robotsTxtState 与 pageFetchState 均为 UNSPECIFIED，无 lastCrawlTime，未见 Google 抓取记录。相反，后三个遗漏页已收录，交接记录有 13/17 次展示。这表明仅看 sitemap 会低估收录，内部链接可能更影响发现。下一轮优先检查购买页内链、补四个可索引 URL，再复查抓取与展示。

## 变更边界

保持 USD 9.90、Creem 脚本及 webhook 行为、GA4 G-0YDYHQCDQC 和事件名、Worker/D1/R2/WAF/Access 绑定、schema.sql、robots.txt 不变。planning-kit-ga4-20261211 发布包的 site/planning-kit/index.html 保持逐字节一致（SHA-256 8aa5e7467c59c5de67bd70241b260d7da1815d58c10a15942e7d344e37a6237a）。归档为 7583 B，线上响应为 7828 B，已核对两处差异均来自 Cloudflare 邮件地址混淆注入。公开快照不含付费 ZIP 或沙箱交付样本，生产发布仍以私有基线 262924e 为准。需人工审查合并后再重新部署 Worker，本次不部署 Pages 或 Worker。
