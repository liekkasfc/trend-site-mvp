# Automiora 收款与交付对账 · 2026-12-24

本次只开 PR，未合并、未部署。由主人决定是否发布。现有 summary 只反映本地台账，无法独立证明零成交。生产发货邮件未开启，买家只能在成功页取下载链接。成功页向 Creem 确认付款后还要查本地订单，缺记录时会继续返回 202。2026-12-29 的 Workers 重定向修复同样只开 PR，未合并、未部署。

## 两条运行路径

使用 Node 22.22 或更新版本，在仓库根目录执行。凭据只通过本地环境、被忽略的 .env 或仓库外文件提供。切勿把密钥写进命令、报告或 Git。

1. 主人合并并部署相应 Worker 后，配置 OPS_API_TOKEN，执行 `node scripts/verify-creem-reconciliation.mjs --mode prod`。也可传 `--token-file <path>` 指向只含 Bearer 值的文件。生产 GET https://api.automiora.com/v1/ops/creem-live/reconcile 和沙箱 GET https://creem-test-api.automiora.com/v1/ops/creem-test/reconcile 共用既有 ops 门禁。配置 token 后匿名 401，授权后 200，结果禁止缓存。未部署时 404 不代表零成交。
2. 无需部署。在本机用权限 0600、本人所有的普通文件保存对应环境的 Creem API key，配置 CLOUDFLARE_ACCOUNT_ID 与 CLOUDFLARE_API_TOKEN，执行 `node scripts/verify-creem-reconciliation.mjs --creem-key-file ~/.config/automiora/creem-live.key`。脚本直读 Creem 与对应 D1，Cloudflare query 接口使用 POST，仅传 SELECT。可立即核对注册与漏单。**单凭 API key 无法读取 Worker 已保存的 secret**。如有部署时使用的本地副本，可通过 CREEM_LIVE_WEBHOOK_SECRET 或 CREEM_TEST_WEBHOOK_SECRET 比较，否则 secretMatches 为 null，退出 1。本地副本不能证明 Worker 当前配置，只有路径一能直接验证。

默认 prod，沙箱用 `--mode test` 和独立凭据。stdout 输出 JSON，默认不写盘。`--json <新文件>` 以 0600 独占创建，拒绝覆盖。退出 0 表示一致且订阅、密钥通过，1 表示异常、无法核验或保存失败。文件保存失败另见 stderr。可由每日运营任务定时执行，退出 1 时先看 errors，优先处理 paidMissingLocally，避免把读取失败记为零成交。脚本还要求报告里每一项差异字段都在（paidMissingLocally、refundedMissingLocally、localMissingInCreem、missingEvents、orphanEvents、paymentDifferences、refundDifferences、amountMismatches、chargebacks、duplicatePayments、webhookMissing、secretMismatch），缺字段或 creem 计数与列表长度对不上都按无法核验退出 1；因此报告来自旧版本 Worker 时不会误判为一致。

## 店铺与交易列表

店铺身份以商品存在性为主判据。Worker 用 CREEM_LIVE_PRODUCT_ID 或 CREEM_TEST_PRODUCT_ID 调用 `GET /v1/products?product_id=…`。直连生产默认使用已登记的规划套件商品 ID，直连沙箱需配置 CREEM_TEST_PRODUCT_ID。商品 ID 和 mode 必须与当前配置一致。支持 snake_case 商品响应的 `status: "active"`，也支持 camelCase 形状的 `archived: false` 和 `storeId`。两种生命周期字段同时出现时须一致，任一表示归档都会报错。商品查不到、环境不符或无法确认启用时，不判定零交易。

店铺 ID 用于交叉核对。生产默认值为 `sto_2f8Q03V1xeBPbsLTm4JCGr`（xentiora），可用 CREEM_LIVE_STORE_ID 覆盖。沙箱店铺 ID 未知，默认仅以商品存在性判断身份，并在顶层 warnings 说明无法独立核对；如已知，可设置 CREEM_TEST_STORE_ID。商品响应缺少 store_id、storeId 和 store.id 时只记 warning，继续核对 webhook 的 store_id。没有预设或商品侧店铺 ID 时，以 webhook 列表提供的店铺 ID 检查各项一致性。店铺 ID 冲突会报错并跳过密钥读取。

交易列表按本商品过滤。Worker 调用 `GET /v1/transactions/search?product_id=…&page_number=…&page_size=50`，product_id 与 `/v1/products` 用的是同一个值（生产 CREEM_LIVE_PRODUCT_ID，沙箱 CREEM_TEST_PRODUCT_ID）。商品 ID 缺失、非法或仍是 REPLACE_ 占位时不再请求交易列表，记 "Missing or invalid configured product ID" 并整体判为不可核验（creem 为 null），绝不输出零成交结论。官方交易响应没有商品字段，归属无法在响应侧复核，因此商品口径是「请求已按商品过滤」：creem.productFilter 给出 productId、applied 和 basis=request，并在 note 里写明这一点。店铺上架第二个商品后，其他商品的交易不会混进本商品的对账。

仅在店铺核验通过、分页完整一致、total_records 为数字 0 且 items 为空数组时，creem.storeReportsZeroTransactions 才为 true，note 显示“Creem 店铺报告交易总数为 0”。有交易但没有已支付记录时，该标记为 false。读不到列表或分页矛盾时 creem 为 null，ok 为 false，详见 errors。脚本独立检查 ok、errors、注册、密钥和每项 mismatch，任何异常均退出 1。total_pages=0 且 total_records=0 的空列表按「结构完整的空」放行，这一口径主人已于 2026-12-28 拍板保持。

## 读报告

- ok 是总判定，mode 是环境，checkedAt 为 UTC 完成时间。errors 列出字段缺失、读取失败和差异名称。HTTP 错误只给状态，不回显响应正文。上游不可用时对应数据为 null，无法比较的差异项省略。
- webhook.targetUrl 为预期回调地址。endpoints 列出端点的 id、脱敏 url（地址不符时为 null）、events、status、exact（严格命中）、eligible（可接收 checkout.completed 的 HTTP 订阅）、secretMatches 与 secretFingerprint。registered 表示有符合订阅条件的端点。命中口径为 origin + pathname 全等、`delivery_mode === 'http'`、mode 与当前环境严格一致（prod 或 test），且店铺相同。缺失 mode 或跨环境的项一律拒绝。webhook.ineligible 按列表索引、有效 ID 和 reasons 逐项说明原因，即使另有合格项也会保留告警。Creem 对 HTTP 投递使用 POST，[GET /v1/webhooks 的响应模型](https://docs.creem.io/api-reference/endpoint/list-webhooks)没有 `method` 字段。若额外出现非 POST 的 method，仅记入 webhook.warnings。CLI、缺失投递模式、其他主机或不同尾斜杠均不命中。只有 ID 有效、命中、status 为 enabled 且事件显式包含 checkout.completed 时，才向专用 secret 端点读取并比对密钥。忽略列表内的 secret。缺失或异常 status 标为 unknown。targetEvents、secretMatches 和 secretFingerprint 取优先匹配项。指纹为 Creem 端 secret 的 SHA-256 前 8 位十六进制，仅供识别，比较使用完整摘要。按 [Creem Webhooks 文档](https://docs.creem.io/code/webhooks)，空事件数组表示全部订阅。本核验按显式订阅要求将其标为未通过，需人工确认。refund.created 建议订阅，缺少它不单独判失败。
- creem.paidCount / refundedCount 统计 paid / refunded 列表，chargedBackCount 统计拒付列表。交易必须有 mode：mode 缺失或与当前环境不符的行记 error 后整行跳过，不进入 paid、refunded 或任何计数。checkoutId 优先取平台值，也可经 orderId 反查 D1。currency 取交易币种，paidMinor / refundedMinor 为最小单位整数，USD 990 表示 9.90 美元。createdAt 是交易时间，未必是退款时间。已退款支付保留原付款，并按累计退款额进入退款列表。金额无法解析的行不进入 paid 也不进入 refunded，不进入任何差异项，只在 errors 里留证据（invalid paidMinor / invalid refundedMinor）。
- 拒付（官方枚举 chargedBack，chargeback、charged_back 视为同一状态）单独计入 creem.chargedBack 与 creem.chargedBackCount，既不计入 paid，也不计入 refunded，含义是已付款后被平台拒付。creem.paid 与 creem.refunded 的每一行带 amountSource，说明该笔金额取自 Creem 的 amount_paid（客户实付）还是 amount（总额，可能含税）。
- d1.orders、refunds、events、deliveries 分别是订单行数、退款行数、checkout.completed 事件行数和交付次数。ordersByCurrency 按 currency 汇总 orders、paidMinor、refundedMinor、deliveries。多次回调可能对应同一订单。
- mismatch.paidMissingLocally / refundedMissingLocally 列出本地缺失或无法定位的交易。localMissingInCreem 是仅在本地找到的订单 checkout ID。missingEvents、orphanEvents 分别标记缺事件的订单和缺订单的事件。结构性差异仍由 paidMissingLocally 与 localMissingInCreem 承担。
- mismatch.paymentDifferences 只比对结构（订单号、币种）。金额不一致单独列为 mismatch.amountMismatches，给出 localPaidMinor、creemMinor 和 source；source 为 amount_paid 表示客户实付，source 为 amount 表示 Creem 侧是含税总额，与本地不含税的 paid_minor 可能天然不同，读数前先看 source。mismatch.chargebacks 单列拒付，localOrder 表示本地是否有对应订单；被拒付的订单在 Creem 侧存在，不算 localMissingInCreem。refundDifferences 对比币种、订单及平台退款额、退款明细合计与订单累计退款。duplicatePayments 标记同一 checkout 多次支付。webhookMissing 和 secretMismatch 分别标记缺有效订阅和已确认的密钥差异，未知状态同时看 errors 与 secretMatches。

## 典型判读

1. ok 为 true，paidCount 为 0，D1 三项均为 0，注册和密钥通过。当前店铺可查历史未显示已付款订单，优先检查流量与需求。注册核验不能证明网络投递或 ZIP 下载端到端可用。
2. paidMissingLocally 非空。平台已收款，本地没有匹配记录。若确认缺订单，买家将卡在 202。立即按订单号排查回调，由主人修复注册或签名配置并处理历史漏单。仅修复未来投递不会补发历史订单。
3. webhookMissing 或 secretMismatch 为 true。回调可能未送达或被 401 拒绝，买家付款后可能拿不到文件。由主人检查地址、启用状态、事件和密钥，随后复跑。
4. chargebacks 非空。平台已把这笔付款拒付，本地仍按已付记录。金额已从客户侧退回，需要人工决定是否调整订单与交付状态。amountMismatches 非空但 source 为 amount 时，多半是 Creem 侧含税总额与本地不含税金额的差，先看 source 再判断是否真的少收。

## 边界

按本商品过滤后分页取全量，其他商品的交易不会混入。每个列表最多 500 页，每页请求 50 条。分页元数据 current_page、total_pages、total_records、next_page、prev_page 都是必填，缺任何一个（包括省略 next_page 或 prev_page）都判分页不完整，该列表报 null 并退出 1。total_pages=0 且 total_records=0 的空列表按「结构完整的空」放行：主人已于 2026-12-28 拍板保持这一口径，本轮未改。其余数量矛盾、页码对不上、rows 长度与 total 不符都判不完整。Creem 单次请求限时 15 秒，对账整体限时 45 秒，超时返回错误，不可据此判断零成交。多次读取不是同一快照，刚付款时可稍后复核。两侧都无记录的历史交易无法发现。字段以 Creem 官方 OpenAPI 为准：`GET /v1/transactions/search` 支持 product_id 等查询参数；TransactionEntity 必填 mode；TransactionStatus 含 chargedBack；PaginationEntity 必填 next_page 与 prev_page；金额字段是 amount 与 amount_paid，单位为分，created_at 是数字时间戳，交易对象有 order 而没有 checkout_id。脚本不重放、不修复、不创建订单，也不推算费率或已结算金额。

## 2026-12-29 Workers 重定向修复

主人 2026-12-27 合并 PR #10 与 #11 并部署 Worker `automiora-api` 后，生产对账端点已上线。2026-12-29 带 OPS_API_TOKEN 实测 `GET https://api.automiora.com/v1/ops/creem-live/reconcile` 恒为 `ok:false`，errors 全部是 `<name> unavailable or invalid JSON`（product、webhooks、transactions/search）与「店铺校验失败，无法读取商品」「missing or inconsistent pagination, incomplete list」；同一 Worker、同一 CREEM_LIVE_API_KEY 的 `POST /v1/creem-live/checkouts` 仍是 200，`api.creem.io` 可达。

根因：Worker 读取 Creem 的代码给 fetch 传了 `redirect: 'error'`。Cloudflare Workers 运行时（workerd）只接受 `'follow'` 与 `'manual'`，`redirect: 'error'` 会在请求发出前立刻抛 `TypeError: Invalid redirect value, must be one of "follow" or "manual" ("error" won't be implemented since it does not make sense at the edge; use "manual" and check the response status code)`。异常被统一 catch 后记为 `<name> unavailable or invalid JSON`，于是真实原因被掩盖成「上游不可用」。Node 的 fetch 支持 `'error'`，所以本地单测和脚本全绿，线上必然失败。已用本地 `wrangler dev`（local workerd，compatibility_date 2026-05-03）复现。

修复：Worker 改用 `redirect: 'manual'`，绝不跟随重定向；上游返回 3xx（301/302/307/308 等）时显式判为错误，记 `<name> HTTP <status>` 并让该列表为 null，沿用既有的 `ok:false` fail-closed 口径，绝不把 3xx 当成成功或零成交。错误字符串契约（`<name> HTTP <status>` 与 `<name> unavailable or invalid JSON`）、`AbortSignal.any([signal, AbortSignal.timeout(15000)])`、以及 `total_pages=0 && total_records=0` 的放行口径均未改动。

注意：直连脚本 `scripts/verify-creem-reconciliation.mjs` 仍用 `redirect: 'error'`，它在 Node 下运行，Node 合法支持该取值，不必改动。回归测试在 `test/creem-reconcile.test.mjs`：断言传给 fetch 的 `redirect` 只能是 `'manual'`，并断言 3xx 响应下对账结果 fail closed、不产生零成交结论。
