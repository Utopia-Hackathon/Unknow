# data/plans/ — 两图制建模数据（D015）

每层一个目录，两张图 + 两张表。契约全文见 `docs/MODEL_REBUILD_PLAN.md`。

```
data/plans/f1/
  plan.svg            ① 平面 SVG（矢量地块，只有方块、无文字）——AI 建模的几何来源
  shops/              ② 店铺图（每块的门头/招牌实拍）——给方块找名字
  source/             平面位图原件（描摹来源，存证）
  plan.json           plan.svg 解析结果（脚本生成）
  plan-indexed.svg    地块编号图（脚本生成，命名工作台用）
  names.json          方块 ↔ 店名 ↔ 店铺图 映射（人填）
  scale.txt           比例尺依据（一句，如「导航屏屏宽 ≈ 60m」）
```

## 工具

```bash
# SVG → plan.json + names.json 模板 + 编号图
node scripts/plan-svg.mjs data/plans/f1/plan.svg --floor f1 --names --indexed

# 校验（结构问题 FAIL；未命名 WARN。重建前用 --strict-names 把未命名也当 FAIL）
node scripts/plan-svg.mjs data/plans/f1/plan.json --check
```

## 状态

| 层 | plan.svg | shops/ | names.json |
| --- | --- | --- | --- |
| f1 | ✅（用户给样例，87 块） | ❌ | 模板已出，0/87 命名 |
| f2–f8 | ❌ | ❌ | — |

**规则**：没图不建模、没店铺图不命名、没名字不进场景（留 `unknown`，禁止编造）。
