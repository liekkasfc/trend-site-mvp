# Automiora 已付款订单交付自愈 · 2026-12-26

本次 PR 不含部署、不含合并、无付费支出。基于 PR #11，未改静态站、GA4、数据库结构或对账逻辑。

## 为什么改

2026-12-26 的排查记录显示，12 月 10 日一位来自日本的访客在 /planning-kit/ 有 7 次页面浏览、停留 30.8 秒，点了两次购买按钮。生产 D1 的 creem_live_orders 为 0 行。点击只能证明购买意图，无法证明已扣款。生产 webhook 是否在 Creem 后台登记至今未核实。

过去即使 Creem 已确认支付，缺少本地行也会一直返回 202。现在买家访问原成功页时，Worker 仍核对 checkout、生产模式、完成及支付状态、商品、价格、订单金额和 USD。仅在缺行时执行以下步骤。

1. 按交易 ID 查询交易，缺 ID 时按订单查全量分页，每页最多 50 条，最多 20 页。仅接受生产环境、同订单、USD、paid 且 refunded_amount 明确为 0 的交易。退款、部分退款、拒付或正退款额返回 410。空结果、缺字段、未知状态、分页不一致、超限或上游故障返回 503，无下载链接。
2. 读取内嵌客户邮箱，或用客户 ID 查询 GET /v1/customers?customer_id=<id>。去空格并转小写，校验失败返回 503。以上失败均不新增权益。
3. 与 webhook 共用 D1 批量写入，按 checkout 生成确定性的 success_selfheal_ 事件，按下述规则记录实付和来源。重读数据库，两个并发请求共享一份权益和同一下载链接。邮件状态为 not_configured，后续匹配的真实回调仍可领取邮件任务。

## 含税订单与收入口径

成功页与 checkout.completed 共用同一校验。checkout 必须为已完成的生产单，数量为 1，订单必须为生产环境已付款的 USD 订单，订单 ID 有效。商品必须处于 active 状态、一次性计费，商品 ID 与订单及配置一致。税前价以 product.price 等于 990 美分为准，fx_* 不参与换算。

[Creem 的订单定义](https://docs.creem.io/api-reference/endpoint/get-checkout.md)中，sub_total、amount_paid、amount_due、tax_amount 和 discount_amount 均非必填。缺失本身不会导致拒单。两条路径采用以下规则。

- amount 必须是正安全整数。提供 sub_total 时必须等于 990。提供 tax_amount 时必须是非负安全整数。两者齐全时校验 `amount = sub_total + tax_amount`，任一缺失就跳过该等式。
- 折扣从应付额扣除。仅接受 discount_amount 缺失或为零。当前数据库约束固定 price_minor 为 990，无法准确记录折后净价，因此有折扣的订单一律拒绝，需人工处理，即使含税实付仍达到 990。
- 优先采用 order.amount_paid，缺失时采用 order.amount_due，两者都缺失才采用 order.amount。paid_source 记录实际来源，paid_minor 必须是介于 990 和 amount 之间的安全整数，含两端。零或无效实付不得回退。校验失败时成功页返回 202，回调返回 422，不新增权益。transaction 缺失时仍须按订单查交易，无法确认退款状态返回 503。

以日本买家小计 990、税额 99 美分为例，paid_minor 记录含税实付 1089，price_minor 仍取数据库默认值 990。利润与收入口径是税前净价 990，税是代收代缴不进收入。实际利润还需扣除成本和退款。相同实付的迟到回调可正常领取邮件任务。若两次上游返回的实付确实不同，仍会触发冲突检查，需人工对账。

## 主人仍需处理

在 Creem 商户后台确认或登记生产 webhook，目标为 POST https://api.automiora.com/v1/creem-live/webhook，订阅 checkout.completed 和 refund.created。将签名密钥与 Worker 的 CREEM_LIVE_WEBHOOK_SECRET 对齐，勿把值写入报告。Worker 仍需配置该变量。成功页补单无需等待回调，但日常对账、发货邮件和退款撤销仍依赖正确的回调配置。邮件服务商尚未配置，当前不会发货邮件。

买家没有回到成功页时无法触发补单。已存在订单沿用本地状态，已退款返回 410。下载接口不查 Creem。交易核验之后发生的退款或拒付，若回调缺失、延迟或先于写库到达，已发链接可能继续有效。需用 reconcile 发现差异并人工核对撤销，对账本身不会撤销权益。

## 合并部署后验收与回滚

先运行 `node scripts/verify-creem-paid-selfheal.mjs`，使用本地 Worker、模拟未付款 checkout 和内存 SQLite，预期 202，无链接，订单和事件均为零。该检查不访问生产。另一个脚本 verify-creem-live-flow.mjs 会创建生产未付款会话，只在获准时运行。

1. 由主人选取已有的真实已付、未退款且本地缺行的订单，私下核对 Creem 商品、金额和 D1。不要删除已有记录或停用回调来构造条件。
2. 两次打开原成功页，均应返回 200 且下载链接一致。勿分享订单标识或链接。
3. 核对 D1 中同一 checkout 仅有一行订单和一条合成事件，订单 ID、实付和来源与 Creem 一致，税前价仍为 990。下载一次，检查文件可读和 delivery_count 增加。
4. 核对 webhook 登记与密钥，运行 `node scripts/verify-creem-reconciliation.mjs --mode prod`，跟进差异。若后续发生全额退款，确认本地状态和原链接均已撤销，访问返回 410。

异常时由主人回滚 Worker 到本次改动前记录的部署版本。静态站如需回退，恢复部署 9ed7a0d9-fb64-44df-b4a2-d9a3f8f53126。回滚不会删除已补订单，保留记录并逐笔对账。
