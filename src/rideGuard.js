// 点选守卫（#133）。
//
// 背景：搜索唯一命中时 `showResult` 会自动替用户出动作（#118-4），结果行本身仍可点。
// 用户（或取证脚本）随后再点同一行，`pickStore` 会二次执行；此时「从入口出发」的一次性开关
// 已在第一次被消费成 false，第二次就落到 `flyToStore`，把正在跑的入口导览覆盖成瞬移——
// 真机实测表现为「点了从入口出发，镜头不动 / 直接跳到 8F」，A13-4 判 FAIL。
//
// 规则只有一条：**同店 + 导览正在跑 = 重复触发，忽略**。换一家店仍然允许改道。
// 抽成纯函数是为了能单测：main.js 有副作用、进不了 Node 测试。
export function isRepeatPick({ targetId, rideTargetId, animating }) {
  if (!targetId || targetId !== rideTargetId) return false;
  return !!animating;
}
