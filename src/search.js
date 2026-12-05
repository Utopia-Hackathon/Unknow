// 店铺搜索：纯函数，无副作用，方便单测。对齐 A02 / A03。
// 三种结果状态：
//   found     - 命中且有坐标 → 高亮 + 路径
//   noCoords  - 公开资料收录但本期无点位 → A03「数据待补」，不虚构坐标
//   notFound  - 完全未收录 → 明确提示，不返回空白

export function searchStores(query, stores, catalogNoCoords = [], floors = []) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return { status: 'empty', matches: [], message: '请输入店名、业态或楼层' };

  const floorName = (id) => floors.find((f) => f.id === id)?.name || id;

  // 平面命名块以 blockId + 模型门脸候选导航，没有旧坐标系的 x/z；
  // navigable 是 UI 注入的显式标记，不会把名录条目误判成可导。
  const isNavigable = (s) => s?.navigable === true || (Number.isFinite(s?.x) && Number.isFinite(s?.z));

  const matches = stores.filter((s) => {
    const hay = [s.name, s.category || s.type || '', floorName(s.floor), s.floor]
      .join(' ').toLowerCase();
    return hay.includes(q);
  });

  // 名录里「只供搜索、不进导航」的条目（x/z 为 null）不能算 found——
  // found 表示可高亮 + 可走路，必须真的有点位。
  const navigable = matches.filter(isNavigable);
  if (navigable.length > 0) {
    return {
      status: 'found',
      matches: navigable,
      message: `找到 ${navigable.length} 家：${navigable.map((s) => s.name).join('、')}`,
    };
  }
  if (matches.length > 0) {
    const s0 = matches[0];
    return {
      status: 'noCoords',
      matches,
      message: `${s0.name}：${s0.coordNote || '暂无导航数据，仅支持搜索'}（数据待补）`,
    };
  }

  const catalog = catalogNoCoords.filter((c) => c.name.toLowerCase().includes(q));
  if (catalog.length > 0) {
    return {
      status: 'noCoords',
      matches: catalog,
      message: `${catalog[0].name}：${catalog[0].note}（数据待补）`,
    };
  }

  return {
    status: 'notFound',
    matches: [],
    message: '未收录该店铺，本期导览不含此品牌',
  };
}
