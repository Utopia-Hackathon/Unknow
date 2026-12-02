# 旧建模 → 新建模替换 · 证据（2026-12-02）

| 图 | 内容 |
| --- | --- |
| `01-all-floors.png` | `/` 全部视图：八层地板 + 店铺体块 |
| `02-f4-third-person.png` | 第三人称看 F4：只显示 F4（高于该层全部隐藏） |
| `03-f4-first-person.png` | F4 第一人称：天花板在、店铺顶面贴天花板 |
| `04-f4-walk-blocked.png` | 朝店铺走 2.6s：停在店铺外（`insideShop=false`，位置 0.1,13.7,8.1） |
| `05-f6-first-person.png` | 切到 F6：F4 隐藏、F6 天花板打开 |

方法与接口说明见 `docs/MODEL_REPLACE.md`。控制台错误：0。
