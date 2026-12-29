# Automiora 已付款订单交付自愈 · 2026-12-26

本次 PR 不含部署、不含合并、无付费支出。基于 PR #11，未改静态站、GA4、数据库结构或对账逻辑。

## 为什么改

2026-12-26 的排查记录显示，12 月 10 日一位来自日本的访客在 /planning-kit/ 有 7 次页面浏览、停留 30.8 秒，点了两次购买按钮。生产 D1 的 creem_live_orders 为 0 行。点击只能证明购买意图，无法证明已扣款。生产 webhook 是否在 Creem 后台登记至今未核实。

过去即使 Creem 已确认支付，缺少本地行也会一直返回 202。现在买家访问原成功页时，Worker 仍核对 checkout、生产模式、完成及支付状态、商品、价格、订单金额和 USD。每次交付前执行第 1 步，仅缺行时执行第 2、3 步。

1. 按交易 ID 查询交易，缺 ID 时按订单查全量分页，每页最多 50 条，逐笔再按 ID 核验详情。仅接受生产环境、同订单、币种代码有效、paid 且 refunded_amount 明确为 null 或 0 的交易。退款、部分退款、拒付或正退款额返回 410。空结果、缺字段、未知状态、分页不一致或上游故障返回 503，无下载链接。
2. 读取内嵌客户邮箱，或用客户 ID 查询 GET /v1/customers?customer_id=<id>。去空格并转小写，校验失败返回 503。以上失败均不新增权益。
3. 与 webhook 共用 D1 批量写入，按 checkout 生成确定性的 success_selfheal_ 事件，按下述规则记录实付和来源。重读数据库，两个并发请求共享一份权益和同一下载链接。邮件状态为 not_configured，后续匹配的真实回调仍可领取邮件任务。

## 含税订单与收入口径

成功页与 checkout.completed 共用同一校验。checkout 必须为已完成的生产单，units 必须明确等于 1，订单必须为生产环境已付款的 USD 订单，订单 ID 有效。商品 ID 必须与固定商品、订单及配置一致，商品为 USD、onetime、exclusive，价格 990 美分。

按 [Creem webhook 示例](https://docs.creem.io/code/webhooks) 核对税外加商品。缺少必需的订单字段或金额不一致时成功页返回 202，完成回调返回 422，转人工逐笔核对。

- order.amount 是税前价，必须等于 990。sub_total 可以省略，提供时必须等于 amount。tax_amount 必须是非负安全整数。
- checkout 和订单不能带折扣。discount_amount 可省略，提供时只接受 0。应付为 amount 加 tax_amount，实付 amount_paid 必须等于 amount_due 且至少为 990。只用 USD 的 order.amount_paid 入账。
- 同币种交易的 amount 必须等于订单税前价，交易 amount_paid 必须等于订单含税实付。交易 tax_amount 如有提供必须等于订单税额。paid 交易的 refunded_amount 为 null 或 0 均表示未退款，字段缺失时拒绝交付。无法确认交易时成功页返回 503，完成回调返回 422。上游 3xx 不跟随并返回 502。
- PLN 等外币交易仍核验生产模式、交易和订单关联、支付与退款状态，不与 USD 订单比较金额。Worker 的 creem.fx 日志仅记录订单 ID 和 fx_currency、fx_rate、fx_amount，供人工对账，不参与金额等式。对账保留 paymentDifferences 的币种提示，不跨币种计算 amountMismatches。外币退款不会自动换算入 USD 账，需人工核实。
- 每次远端核验共用 8 秒、最多 8 次请求，包括 checkout、分页、交易详情及客户查询。超限返回 504 并提示稍后重试，不读取 R2。持续超限需人工逐笔核对。

summary 的 totals 与 reconcile 的 d1.ordersByCurrency 按币种展示两项指标。税是代收代缴款，不进收入。

- revenue_minor 为 sum(price_minor)，即退款及成本扣除前的税前销售收入，每单 990 美分。核算利润还须扣除退款中的税前部分及成本。测试账无税前价格时返回 null。
- net_collected_minor 为实付减已登记退款，含税，仅表示经手净额。summary 保留 net_minor 作为兼容别名。一单税前 990、税 99、无退款时，两项分别为 990 和 1089。

## 人工逐笔对账

1. Missing required order details 或 email 表示必需字段缺失。私下核对原订单、商品、数量、付款明细和客户邮箱。Order verification failed 表示订单校验不通过，Transaction verification unavailable 或 Unverified production transaction 表示交易状态或金额无法确认。
2. Discounted order 表示检测到折扣，核查折扣、税额和实际收款，不自动发货。
3. Verification limit reached 表示远端查询超出预算，稍后重试。持续出现时按订单逐笔检查交易分页、退款和拒付状态，人工核对后再处理交付。

## 交付边界与冲突处理

- 归档会阻止新建结账。历史订单仍需满足上述条件，包括商品价格，改价或字段缺失可能导致旧链接无法下载。
- 同额迟到回调可以领取邮件任务。若已补单 1089、迟到回调实付 1080 且交易校验通过，回调返回 409，保留原订单与令牌，金额冲突期间拒绝下载，不发送邮件，需人工补发。运行 verify-creem-reconciliation.mjs 时，若远端交易实付与本地不同，会在 amountMismatches 中体现。脚本不读取 409 响应，若仅回调金额不同、远端交易仍与本地一致，还需检查回调日志。

## 主人仍需处理

在 Creem 商户后台确认或登记生产 webhook，目标为 POST https://api.automiora.com/v1/creem-live/webhook，订阅 checkout.completed 和 refund.created。将签名密钥与 Worker 的 CREEM_LIVE_WEBHOOK_SECRET 对齐，勿把值写入报告。Worker 仍需配置该变量。成功页补单无需等待回调，但日常对账、发货邮件和退款撤销仍依赖正确的回调配置。邮件服务商尚未配置，当前不会发货邮件。

买家没有回到成功页时无法触发补单。已存在订单的成功页和下载 GET、HEAD 都核验远端交易。下载通过本地 checkout_id 查询原订单，核对本地订单、商品、币种和实付后再查交易。已确认退款或拒付返回 410，查询失败时不读取 R2。远端检查不会改写本地退款账，也无法消除核验与交付之间的时间差，补单后仍需逐笔对账。

## 合并部署后验收与回滚

仅经主人批准后合并和部署。部署前记录当前生产 Worker 版本以便回滚，部署必须带 `--keep-vars`。本地运行 `node --test --test-name-pattern=workerd test/creem-live.test.mjs` 可验证两个入口拒绝重定向。

先运行 `node scripts/verify-creem-paid-selfheal.mjs`，使用本地 Worker、模拟未付款 checkout 和内存 SQLite，预期 202，无链接，订单和事件均为零。该检查不访问生产。另一个脚本 verify-creem-live-flow.mjs 会创建生产未付款会话，只在获准时运行。

1. 由主人选取已有的真实已付、未退款且本地缺行的订单，私下核对 Creem 商品、金额和 D1。不要删除已有记录或停用回调来构造条件。
2. 两次打开原成功页，均应返回 200 且下载链接一致。勿分享订单标识或链接。
3. 核对 D1 中同一 checkout 仅有一行订单和一条合成事件，订单 ID、实付和来源与 Creem 一致，税前价仍为 990。下载一次，检查文件可读和 delivery_count 增加。
4. 核对 webhook 登记与密钥，运行 `node scripts/verify-creem-reconciliation.mjs --mode prod`，跟进差异。若后续发生全额退款，确认本地状态和原链接均已撤销，访问返回 410。

异常时由主人回滚 Worker 到本次改动前记录的部署版本。静态站如需回退，恢复部署 9ed7a0d9-fb64-44df-b4a2-d9a3f8f53126。回滚不会删除已补订单，保留记录并逐笔对账。
