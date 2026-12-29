# Automiora 生产付款回调登记核验 · 2026-12-29

**生产 API key 疑似缺少 `webhooks:read`（待确认），无法判断是否已登记。** 生产对账能读商品和交易，但 `GET /v1/webhooks` 返回 403。403 也可能源于店铺或其他权限限制。请在 Creem 后台检查该 key 的 scope 列表，或通过 Creem 返回的可读拒绝原因确认。列表不完整时 `registered` 保持 null。D1 零订单不能证明端点缺失。旧 Worker 只报告状态码，本次未部署。新版本只输出固定诊断码（如 missing_scope 或 invalid_key，最多 200 字符），不转发错误正文。无法判定时只报状态码。

依据 [Creem Webhooks 权限与管理说明](https://docs.creem.io/code/webhooks)、[列表接口](https://docs.creem.io/api-reference/endpoint/list-webhooks) 和 [创建请求及返回字段](https://docs.creem.io/api-reference/endpoint/create-webhook)。

## 主人任选一种只读解法

1. 在 Creem 生产店铺核对 Worker 当前 key，如缺失则增加 `webhooks:read`。使用下方第一条命令复核。也可通过环境变量 OPS_API_TOKEN 运行，省略 --token-file。此路径比对 Worker 中的密钥。
2. 新建同一生产店铺的只读 key，授予 `webhooks:read`。直连时逐条核对 webhook 的 store_id，默认要求 `sto_2f8Q03V1xeBPbsLTm4JCGr`，可通过 CREEM_LIVE_STORE_ID 覆盖。缺失或不一致时停止。将 key 单独保存在仓库外本人所有的 0600 普通文件，通过安全环境注入与 Worker 一致的 CREEM_LIVE_WEBHOOK_SECRET，运行第二条命令。此路径不依赖 D1，核对本地密钥。

```sh
rtk node scripts/verify-creem-webhook-registration.mjs --token-file "$HOME/.config/automiora/ops"
rtk node scripts/verify-creem-webhook-registration.mjs --creem-key-file "$HOME/.config/automiora/creem"
```

默认只读。exists 表示地址存在，enabled 表示启用，checkout 和 refund 分别检查是否显式订阅 checkout.completed 和 refund.created。空数组在 Creem 表示全部，本脚本沿用显式订阅要求。secretMatches 为 null 表示未能比较。任何一项无法确认或未通过都退出非零。遇到重复、禁用、配置异常或密钥不符，由主人检查原端点，勿重复创建。

## 仅在整店没有任何 webhook 且主人批准后创建

即使 exists=false，只要店铺已有任何端点，脚本也不会创建。请主人在后台判断是否需要新增。列表为空时没有店铺身份依据，storeVerified=false 表示未能自动验证。主人须在后台核对 key 所属生产店铺并确认整店没有 webhook，再传入独立的 `--confirm-store-has-no-webhooks`。

主人还须确认同一把生产 key 具备 `webhooks:read` 和 `webhooks:write`，且只读结果为 exists=false。请勿并发执行。公开 API 没有文档化的 scope 自查接口，--confirm-webhooks-write 表示主人已在后台核对，最终权限由 Creem 强制执行。脚本重新完整分页检查，只有整店列表为空且两个确认开关齐全才会尝试一次 POST。禁止用写请求探测权限。

```sh
rtk node scripts/verify-creem-webhook-registration.mjs --creem-key-file "$HOME/.config/automiora/creem" --apply --confirm-webhooks-write --confirm-store-has-no-webhooks
```

请求使用下方目标 URL、delivery_mode=http、name=Automiora live 和上述两个事件。Creem 生成并返回 secret，创建请求不接受自定义 secret。**创建前必须安排签名密钥同步，否则新回调可能验签失败。** 脚本不打印、不保存、不修改密钥。created=true 且 secretMatches=false 时已创建但尚未通过，主人需在 Creem 安全查看生成的密钥，另行批准同步 Worker 和本地密钥，再只读复查。网络异常或结果不确定时先只读复核，不直接重试写入。

## 本次生产只读实跑

`rtk node --env-file=/Users/max/code/trend-site-mvp/.env scripts/verify-creem-webhook-registration.mjs` 退出 1。未执行生产写入。

```json
{
  "ok": false,
  "target": "https://api.automiora.com/v1/creem-live/webhook",
  "exists": null,
  "enabled": null,
  "checkout": null,
  "refund": null,
  "secretMatches": null,
  "errors": [
    "webhooks HTTP 403",
    "Cannot confirm registration. Check webhooks:read and store identity."
  ],
  "secretSource": "Worker"
}
```
