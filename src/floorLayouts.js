// ⚠️ D015（2026-11-30，用户直接指令）：斜拍判读不再是建模真源——「旧的每一层的参考图都不要了」。
// 楼层几何与铺位改走两图制重建（每层平面 SVG + 店铺图），计划与契约见 docs/MODEL_REBUILD_PLAN.md。
// 本文件保留作历史与过渡（现场景仍在用），重建完成后整体替换。
//
// 楼层布局真源（Issue #102 / C-12）——**由实拍导览牌 floor-guides/ 人工判读**，不是凭空估。
//
// 坐标系：米，原点 = 中庭中心，x 向东、z 向南（与 three.js 的 x/z 一致，y 向上）。
// 之所以不用「像素坐标」：导览牌是斜拍，像素会被透视拉伸；这里只保留**拓扑与相对比例**，
// 精度按 D008「相对位置合理 + 楼层正确」，不追求米级。
//
// 判读依据：public/assets/zhenghongcheng/floor-guides/floor-guide-{1..8}f.jpg
// 每层的 outline / atrium / verticals 直接照图取点；shops 只登「图上有名字」的，不编造。
//
// 字段：
//   outline   外轮廓多边形 [[x,z],...]，顺时针
//   atrium    中庭开口（多边形或 {cx,cz,rx,rz} 椭圆）
//   islands   中庭里的可站板块（如 1F 中央岛台），可缺省
//   verticals 垂直交通 [{type:'escalator'|'elevator'|'ramp'|'stairs', x, z, label?}]（判读原始记录；
//              运行时跨层用的是 building.js 的 VERTICAL_CORES）
//   shops     铺位 [{name, unit?, x, z, w, d, face:'n'|'s'|'e'|'w'}]，w/d 是示意尺寸
//   zones     非商业区域 [{type:'parking', polygon}]，如 3F/4F 同层停车楼，可缺省
//   note      判读备注（哪些看不清、哪些存疑）
//
// **这些是判读坐标，不是世界坐标**：运行时经 building.js 的 REGISTRATION 平移到契约坐标系
// （中庭轴线 (6,-4)）。精度为拓扑级（斜拍导览牌），逐层正交图到位后按比例尺校正（#106）。

export const FLOOR_LAYOUTS = {
  // ── 1F 入口层（#102：入口在这里）────────────────────────────────
  // 判读要点：科源路在南侧；地铁口 B/C/D 分别在左下/右下/上中。
  // 图上可见铺位号：瑞幸 L161、Peet's L135A、蔚来-160。
  f1: {
    name: '1F 精品',
    // 2026-11-29 用 A 的正交图（docs/evidence/ortho-1129/l1-navscreen-1129.jpg）校准过一轮：
    // 与斜拍导览牌相比，主要修正「中央岛台」与「地铁口 D 在正上方」两处。
    source: 'ortho-1129/l1-navscreen（正交屏摄）+ floor-guide-1f.jpg 交叉校验',
    outline: [
      [-23, -8], [-20, -13], [-14, -12], [-10, -15], [-2, -19], [6, -18],
      [13, -14], [20, -11], [22, -6], [22, 0], [19, 6], [15, 10],
      [8, 13], [0, 14], [-8, 13], [-15, 10], [-20, 6], [-23, 0],
    ],
    // 中央大中庭，岛台（Rolex/Tory Burch/SKII/迪奥）在中庭内
    atrium: { cx: 0, cz: -2, rx: 9, rz: 7 },
    // 中央岛台：正交图确认 Rolex / Tory Burch / SKII / 迪奥 / B&C 在中庭里的岛上，不在外圈。
    // 没有这块板，这些店只能悬在中庭洞上方（evidence: ortho，PR #110）。
    islands: [
      { name: '中央岛台', evidence: 'ortho', polygon: [[-6, -8], [4, -8], [4.5, 5.5], [-6, 5.5]] },
    ],
    verticals: [
      { type: 'ramp', x: -18, z: -13, label: '坡道' },
      { type: 'ramp', x: -17, z: -5, label: '坡道' },
      { type: 'ramp', x: -15, z: 2, label: '坡道' },
      { type: 'ramp', x: -13, z: 8, label: '坡道' },
      { type: 'ramp', x: -1, z: -18, label: '地铁口 D' },
      { type: 'elevator', x: -7, z: -4, label: '1号电梯厅' },
      { type: 'elevator', x: 0, z: 6, label: '2号电梯厅' },
      { type: 'elevator', x: 12, z: -2, label: '3号电梯厅' },
      { type: 'elevator', x: -16, z: 0, label: '直梯' },
      { type: 'escalator', x: 9, z: -5, label: '扶梯' },
      { type: 'escalator', x: 9, z: 1, label: '扶梯' },
      { type: 'escalator', x: 7, z: 7, label: '扶梯' },
    ],
    shops: [
      // 上侧（北）
      { name: '瑞幸咖啡', x: -13, z: -12, w: 3.5, d: 3, face: 's', unit: 'L161' },
      { name: 'GUVE 高梵', x: 2, z: -13, w: 3.5, d: 3, face: 's' },
      { name: 'Hugo Boss', x: 13, z: -14, w: 4.5, d: 3.5, face: 's' },
      // 左侧（西）
      { name: 'LONGINES', x: -14, z: -8, w: 4, d: 3, face: 'e' },
      { name: 'RADO', x: -17, z: -6, w: 3, d: 3, face: 'e' },
      { name: 'LONGINES 临时柜', x: -8, z: -8, w: 3, d: 2.5, face: 's' },
      // 右侧（东）
      { name: '始祖鸟', x: 19, z: -7, w: 3.5, d: 3.5, face: 'w' },
      { name: 'Birkenstock', x: 16, z: -2, w: 3.5, d: 3, face: 'w' },
      { name: '雅诗兰黛', x: 13, z: -3, w: 3.5, d: 3, face: 'w' },
      { name: 'WHOO', x: 18, z: -1, w: 3, d: 3, face: 'w' },
      { name: '娇韵诗', x: 18, z: 2, w: 3, d: 3, face: 'w' },
      { name: 'Givenchy', x: 14, z: 2, w: 3.5, d: 3, face: 'w' },
      { name: 'Guerlain', x: 15, z: 7, w: 3.5, d: 3, face: 'w' },
      // 中央岛台（正交图确认：这四家在中庭里，不在边缘）
      { name: 'Rolex', x: 2, z: -6, w: 3, d: 2.5, face: 's' },
      { name: 'Tory Burch', x: 0, z: -2, w: 3.5, d: 3, face: 's' },
      { name: 'SKII', x: 2, z: 1, w: 3, d: 2.5, face: 'e' },
      { name: '迪奥', x: 0, z: 4, w: 3, d: 2.5, face: 'e' },
      // 中区
      { name: 'B&C', x: -4, z: 2, w: 3.5, d: 2.5, face: 'e' },
      { name: 'Sisley', x: -1, z: 7, w: 3, d: 2.5, face: 'n' },
      { name: 'CPB', x: 3, z: 8, w: 3, d: 2.5, face: 'n' },
      { name: '芭比波朗', x: 1, z: 11, w: 3, d: 2.5, face: 'n' },
      { name: '宝罗兰', x: 11, z: 4, w: 3, d: 2.5, face: 'w' },
      // 下侧（南，临科源路）
      { name: 'Peet\u2019s Coffee', x: -7, z: 4, w: 4, d: 2.5, face: 'e', unit: 'L135A' },
      { name: '蔚来', x: -13, z: 12, w: 4, d: 2.5, face: 'n', unit: '-160' },
      { name: '星巴克', x: -4, z: 13, w: 4, d: 2.5, face: 'n' },
      { name: 'Fenty Beauty', x: 8, z: 13, w: 4, d: 2.5, face: 'n' },
      { name: 'Prada', x: 16, z: 12, w: 4, d: 3, face: 'n' },
    ],
    note: '入口位置：正交图显示地铁口 D 在正上方（北），南侧临科源路为主界面——大门建议设在南侧中部（星巴克/Fenty 之间），与大堂扶梯连通；具体门位待现场照片确认。',
  },

  // ── 2F 黄金珠宝 + 运动 ───────────────────────────────────────
  f2: {
    name: '2F 珠光',
    source: 'floor-guide-2f.jpg（2026-11-23 实拍）',
    outline: [
      [-21, -7], [-17, -11], [-9, -10], [-2, -12], [6, -11], [14, -9],
      [19, -5], [19, 2], [15, 7], [8, 11], [1, 12], [-7, 11], [-15, 9], [-20, 4], [-21, -1],
    ],
    atrium: { cx: 5, cz: -4, rx: 6.5, rz: 4.5 },
    verticals: [
      { type: 'elevator', x: -6, z: -3, label: '1号电梯厅' },
      { type: 'elevator', x: 2, z: 7, label: '2号电梯厅' },
      { type: 'elevator', x: 12, z: -1, label: '3号电梯厅' },
      { type: 'escalator', x: -8, z: -6, label: '扶梯' },
      { type: 'escalator', x: -4, z: -6, label: '扶梯' },
      { type: 'escalator', x: 1, z: -5, label: '扶梯' },
      { type: 'escalator', x: 9, z: 0, label: '扶梯' },
      { type: 'escalator', x: 4, z: 6, label: '扶梯' },
      { type: 'ramp', x: -14, z: 1, label: '坡道' },
      { type: 'ramp', x: -13, z: 5, label: '坡道' },
    ],
    shops: [
      // 上侧（北）
      { name: '周大福', x: -14, z: -8, w: 4, d: 2.5, face: 's', unit: 'L230' },
      { name: '诗普琳', x: -17, z: -5, w: 3, d: 2.5, face: 'e', unit: 'L2_M04' },
      { name: '中国珠宝', x: -16, z: -2, w: 3, d: 2.5, face: 'e', unit: 'L2_M05' },
      { name: '六福', x: -18, z: -1, w: 3, d: 2.5, face: 'e', unit: 'L227B' },
      { name: 'DR', x: -9, z: -7, w: 3, d: 2.5, face: 's', unit: 'L232' },
      { name: 'UGG', x: -4, z: -8, w: 3, d: 2.5, face: 's' },
      { name: 'Hechter Paris', x: 5, z: -8, w: 4, d: 2.5, face: 's' },
      { name: 'PORTS', x: 11, z: -7, w: 3.5, d: 2.5, face: 's' },
      { name: '中国黄金', x: 0, z: -6, w: 3, d: 2.5, face: 's' },
      { name: '周大福时尚', x: 15, z: -5, w: 3.5, d: 2.5, face: 'w', unit: 'L2_M03' },
      // 右中（运动）
      { name: 'MISS SIXTY', x: 16, z: -2, w: 3.5, d: 2.5, face: 'w' },
      { name: 'Max&Co', x: 16, z: 1, w: 3, d: 2.5, face: 'w' },
      { name: 'Sandro', x: 1, z: -2, w: 3, d: 2.5, face: 'e' },
      { name: 'Maje', x: 4, z: -2, w: 3, d: 2.5, face: 'e' },
      { name: '藏宝金', x: 6, z: -3, w: 3, d: 2.5, face: 'w', unit: 'L2_M06' },
      { name: 'IRO', x: 12, z: 1, w: 2.5, d: 2, face: 'w' },
      { name: 'The North Face', x: -6, z: -2, w: 4, d: 2.5, face: 'e', unit: 'L222' },
      { name: 'Self portrait', x: -3, z: 0, w: 3, d: 2.5, face: 'e' },
      { name: '长城', x: -9, z: 1, w: 3, d: 2.5, face: 'e' },
      { name: 'KOLON SPORT', x: 0, z: 2, w: 4, d: 2.5, face: 'e' },
      { name: 'Monologue', x: 7, z: 3, w: 3, d: 2.5, face: 'w' },
      { name: 'Lululemon', x: 12, z: 3, w: 3.5, d: 2.5, face: 'w' },
      { name: 'Wilson', x: 12, z: 5, w: 3, d: 2.5, face: 'w', unit: 'L206B' },
      // 下侧（南）
      { name: 'Polo Ralph Lauren', x: 10, z: 7, w: 4, d: 2.5, face: 'n' },
      { name: '昂跑', x: 12, z: 8, w: 3, d: 2, face: 'n', unit: 'L207A' },
      { name: 'HOKA', x: 14, z: 9, w: 3, d: 2, face: 'n' },
      { name: 'TSUBO', x: 4, z: 8, w: 3, d: 2.5, face: 'n' },
      { name: 'ECCO', x: 14, z: 11, w: 3, d: 2, face: 'n', unit: 'L208' },
      { name: '白岚', x: 2, z: 10, w: 3, d: 2, face: 'n' },
      { name: 'EVISU', x: 6, z: 10, w: 3, d: 2, face: 'n' },
      { name: '岚图·新', x: -5, z: 5, w: 3, d: 2.5, face: 'e' },
      { name: 'Salomon', x: 1, z: 6, w: 3, d: 2.5, face: 'e' },
    ],
    note: '1F/2F 有 izi_07/izi_10 平面图（带铺位号），可与本判读交叉校验。',
  },

  // ── 3F 少淑女装（左侧含同层停车场）────────────────────────────
  // 判读要点：**左侧一大块是 L3 同层停车楼**（图上带车位格 + 寻车屏），不是商业区。
  f3: {
    name: '3F 少淑',
    source: 'floor-guide-3f.jpg（2026-11-23 实拍）',
    outline: [
      [-22, -4], [-19, -9], [-11, -9], [-3, -11], [5, -10], [13, -9],
      [18, -5], [18, 2], [14, 7], [7, 10], [0, 11], [-9, 10], [-17, 8], [-22, 3],
    ],
    atrium: { cx: 6, cz: -3, rx: 6, rz: 4 },
    verticals: [
      { type: 'elevator', x: -4, z: -3, label: '1号电梯厅' },
      { type: 'elevator', x: 2, z: 7, label: '2号电梯厅' },
      { type: 'elevator', x: 12, z: -2, label: '3号电梯厅' },
      { type: 'escalator', x: -6, z: -5, label: '扶梯' },
      { type: 'escalator', x: -2.5, z: -5, label: '扶梯' },
      { type: 'escalator', x: 2, z: -5, label: '扶梯' },
      { type: 'escalator', x: 8, z: 1, label: '扶梯' },
      { type: 'escalator', x: 0, z: 6, label: '扶梯' },
      { type: 'escalator', x: 6, z: 8, label: '扶梯' },
      { type: 'ramp', x: -10, z: 1, label: '坡道' },
      { type: 'ramp', x: -8, z: 4, label: '坡道' },
    ],
    shops: [
      { name: 'PINKROSE', x: -13, z: -7, w: 3.5, d: 2.5, face: 's' },
      { name: 'GELATO PIQUE', x: -5, z: -8, w: 4, d: 2.5, face: 's' },
      { name: 'GGCC', x: 4, z: -8, w: 3.5, d: 2.5, face: 's' },
      { name: 'LM-A', x: -10, z: -6, w: 3, d: 2.5, face: 's' },
      { name: 'LM-B', x: -6, z: -6, w: 3, d: 2.5, face: 's' },
      { name: 'REBECCA', x: -6, z: -4, w: 3, d: 2.5, face: 's' },
      { name: '爱慕', x: -1, z: -6, w: 3, d: 2.5, face: 's', unit: 'L328' },
      { name: 'NEI WAI', x: 2, z: -6, w: 3, d: 2.5, face: 's', unit: 'L329' },
      { name: 'REVAN', x: 5, z: -6, w: 3, d: 2.5, face: 's' },
      { name: 'TT.1995', x: 10, z: -6, w: 3, d: 2.5, face: 's' },
      { name: '代字行', x: 13, z: -5, w: 3, d: 2.5, face: 'w' },
      { name: 'MELAND', x: -8, z: -1, w: 4, d: 3, face: 'e' },
      { name: '耳诺', x: 3, z: -3, w: 2.5, d: 2, face: 'w' },
      { name: 'IDPAN', x: 13, z: -1, w: 3, d: 2.5, face: 'w', unit: 'L303' },
      { name: 'ZUCZUG', x: 2, z: -1, w: 3, d: 2.5, face: 'w', unit: 'L320' },
      { name: 'AUM HOME', x: -1, z: 1, w: 3.5, d: 2.5, face: 'e' },
      { name: 'Orange Season', x: 9, z: -1, w: 3.5, d: 2.5, face: 'w' },
      { name: 'STACCATO', x: 1, z: 2, w: 3, d: 2.5, face: 'e', unit: 'L3_S01' },
      { name: 'Teenmix', x: -1, z: 4, w: 3, d: 2.5, face: 'e' },
      { name: 'mio', x: 3, z: 3, w: 2.5, d: 2, face: 'w' },
      { name: 'LAMY', x: 4, z: 5, w: 2.5, d: 2, face: 'w' },
      { name: 'Mo&Co.edition', x: 10, z: 2, w: 3.5, d: 2.5, face: 'w' },
      { name: 'MAXRIENY', x: 10, z: 4, w: 3.5, d: 2.5, face: 'w' },
      { name: 'URLAZH', x: 11, z: 6, w: 3, d: 2.5, face: 'w', unit: 'L308' },
      { name: 'UDV', x: -4, z: 5, w: 3, d: 2.5, face: 'e' },
      { name: 'ST&SAT', x: 0, z: 6, w: 3, d: 2.5, face: 'e' },
      { name: 'MARYKK', x: 5, z: 7, w: 3, d: 2.5, face: 'n' },
      { name: '茵', x: 2, z: 9, w: 3, d: 2, face: 'n', unit: 'L314' },
      { name: 'L310 歌舞', x: 9, z: 9, w: 3, d: 2, face: 'n', unit: 'L310' },
      { name: '番茄口袋', x: -4, z: 9, w: 3, d: 2, face: 'n' },
      { name: 'DESIGNICE', x: 6, z: 10, w: 3, d: 2, face: 'n' },
    ],
    // 停车楼是「区域」不是铺位：只铺灰面 + 车位线，不做体块、不挂招牌
    zones: [
      { type: 'parking', name: 'L3 同层停车场', polygon: [[-18.5, -2], [-9.5, -2], [-9.5, 8], [-18.5, 8]], evidence: 'guide' },
    ],
    note: '左侧整块是 L3 同层停车楼（带寻车屏），不是商业铺位；入口/动线与停车区要分开。',
  },

  // ── 4F 潮流（左侧同层停车楼 + 4 处坡道）──────────────────────
  f4: {
    name: '4F 潮玩',
    source: 'floor-guide-4f.jpg（2026-11-23 实拍）',
    outline: [
      [-22, -5], [-18, -10], [-10, -9], [-2, -11], [6, -10], [14, -8],
      [18, -4], [18, 2], [14, 7], [7, 10], [0, 10], [-9, 9], [-17, 7], [-22, 2],
    ],
    atrium: { cx: 7, cz: -4, rx: 6, rz: 4 },
    verticals: [
      { type: 'elevator', x: -4, z: -2, label: '1号电梯厅' },
      { type: 'elevator', x: 3, z: 6, label: '2号电梯厅' },
      { type: 'elevator', x: 12, z: 1, label: '3号电梯厅' },
      { type: 'escalator', x: -5, z: -4, label: '扶梯' },
      { type: 'escalator', x: -2, z: -4, label: '扶梯' },
      { type: 'escalator', x: 3, z: -5, label: '扶梯' },
      { type: 'escalator', x: 9, z: 0, label: '扶梯' },
      { type: 'escalator', x: 5, z: 5, label: '扶梯' },
      { type: 'escalator', x: 8, z: 7, label: '扶梯' },
      { type: 'ramp', x: -9, z: 0, label: '坡道 04' },
      { type: 'ramp', x: -9, z: 4, label: '坡道 02' },
      { type: 'ramp', x: -8, z: 7, label: '坡道 03' },
      { type: 'ramp', x: -4, z: 8, label: '坡道 01' },
    ],
    shops: [
      { name: '头号玩家', x: -18, z: -6, w: 3.5, d: 2.5, face: 'e' },
      { name: '西西弗', x: -12, z: -7, w: 4, d: 2.5, face: 's' },
      { name: '中国李宁', x: -1, z: -7, w: 3.5, d: 2.5, face: 's' },
      { name: '茉彡', x: 8, z: -7, w: 3, d: 2.5, face: 's' },
      { name: '酷乐潮玩', x: 13, z: -6, w: 3.5, d: 2.5, face: 'w' },
      { name: '全棉时代', x: 16, z: -3, w: 3.5, d: 2.5, face: 'w' },
      { name: 'F2L429', x: -6, z: -5, w: 3, d: 2.5, face: 's', unit: 'F2L429' },
      { name: 'COVER 蔻弗', x: 1, z: -5, w: 3.5, d: 2.5, face: 's' },
      { name: '一撇一捺', x: 5, z: -4, w: 3, d: 2.5, face: 's' },
      { name: 'ANYSPOOR 集合店', x: -9, z: -3, w: 4, d: 2.5, face: 'e' },
      { name: 'ARIOSE YEARS', x: 14, z: -1, w: 3.5, d: 2.5, face: 'w' },
      { name: 'd\u2019zzit', x: 7, z: -1, w: 3, d: 2.5, face: 's' },
      { name: 'MLB', x: 1, z: -1, w: 3, d: 2.5, face: 's' },
      { name: 'MO&CO.', x: 13, z: 1, w: 3.5, d: 2.5, face: 'w' },
      { name: 'FPA', x: 5, z: 2, w: 3, d: 2.5, face: 'w' },
      { name: 'L4-S02 蕉下', x: 3, z: 3, w: 3.5, d: 2.5, face: 'w', unit: 'L4-S02' },
      { name: 'indicia', x: 12, z: 4, w: 3, d: 2.5, face: 'w', unit: 'L407' },
      { name: '织布改衣', x: 15, z: 3, w: 2.5, d: 2, face: 'w' },
      { name: '上集', x: 11, z: 6, w: 3, d: 2.5, face: 'w' },
      { name: 'Baizhuo', x: 10, z: 8, w: 3, d: 2.5, face: 'w' },
      { name: 'MMLG', x: 4, z: 7, w: 3, d: 2.5, face: 'n' },
      { name: 'E\u00b7LAND', x: 2, z: 8, w: 3, d: 2, face: 'n' },
      { name: 'ONLY', x: 5, z: 9, w: 3, d: 2, face: 'n', unit: 'L417' },
      { name: 'BOSIDENC', x: 3, z: 10, w: 3.5, d: 2, face: 'n' },
      { name: 'Teenie weenie 生活', x: 9, z: 9, w: 3.5, d: 2, face: 'n' },
    ],
    zones: [
      { type: 'parking', name: 'L4 同层停车场', polygon: [[-18.5, -2], [-9.5, -2], [-9.5, 8], [-18.5, 8]], evidence: 'guide' },
    ],
    note: '左侧整块是 L4 同层停车楼 + 4 处坡道（01-04）；商业区在右侧。',
  },

  // ── 5F 运动 / 儿童馆 / 3C数码馆（#102 P0-2 样板层）──────────────
  // 业态依据：现场 L5 总览牌（A 转述）+ 本图。
  // 注意：B 的 field-1129/f5/ 实拍到货后，招牌优先用照片，本表店名仅作「位置占位」。
  f5: {
    name: '5F 潮动',
    source: 'floor-guide-5f.jpg（2026-11-23 实拍）',
    outline: [
      [-21, -8], [-18, -12], [-12, -11], [-5, -13], [2, -13], [9, -13],
      [16, -12], [20, -8], [21, -1], [19, 5], [15, 9], [8, 12],
      [1, 13], [-7, 12], [-14, 10], [-19, 6], [-21, 0],
    ],
    atrium: { cx: 6, cz: -5, rx: 7, rz: 4.5 },
    verticals: [
      { type: 'elevator', x: -8, z: -4, label: '1号电梯厅' },
      { type: 'elevator', x: -2, z: 8, label: '2号电梯厅' },
      { type: 'elevator', x: 13, z: -1, label: '3号电梯厅' },
      { type: 'escalator', x: -9, z: -6, label: '扶梯' },
      { type: 'escalator', x: -4, z: -7, label: '扶梯' },
      { type: 'escalator', x: 3, z: -6, label: '扶梯' },
      { type: 'escalator', x: 10, z: 2, label: '扶梯' },
      { type: 'escalator', x: 7, z: 6, label: '扶梯' },
      { type: 'escalator', x: 4, z: 9, label: '扶梯' },
    ],
    shops: [
      // 上侧（北）
      { name: 'jnby BY JNBY', x: -19, z: -7, w: 4, d: 3, face: 'e' },
      { name: 'FILA KIDS', x: -16, z: -9, w: 4, d: 3, face: 's' },
      { name: 'moodytiger', x: -12, z: -10, w: 3.5, d: 3, face: 's' },
      { name: 'ANTA', x: -1, z: -10, w: 4, d: 3, face: 's' },
      { name: 'CONVERSE', x: 8, z: -10, w: 4, d: 3, face: 's' },
      { name: 'ADIDAS', x: 15, z: -9, w: 4.5, d: 3.5, face: 's' },
      // 右侧（东）
      { name: 'NIKE', x: 18, z: -5, w: 4.5, d: 3.5, face: 'w' },
      { name: 'NIKE KIDS', x: 19, z: -1, w: 3.5, d: 3, face: 'w' },
      { name: 'PUMA SNEAKER BOX', x: 13, z: -3, w: 4, d: 3, face: 'w' },
      { name: 'Sprandi', x: 12, z: 0, w: 3, d: 2.5, face: 'w', unit: 'L504' },
      { name: 'PEACEBIRD MAN', x: 14, z: 3, w: 3.5, d: 3, face: 'w', unit: 'L505' },
      { name: 'New Balance', x: 14, z: 6, w: 3.5, d: 3, face: 'w' },
      { name: 'ASICS', x: 15, z: 9, w: 3, d: 2.5, face: 'w' },
      { name: 'SKECHERS', x: 17, z: 11, w: 3.5, d: 2.5, face: 'n' },
      { name: '李宁', x: 18, z: 13, w: 3.5, d: 2, face: 'n' },
      // 中上
      { name: 'Champion', x: -5, z: -6, w: 3.5, d: 3, face: 's' },
      { name: 'JACK&JONES', x: 3, z: -4, w: 3.5, d: 2.5, face: 's' },
      { name: 'Under Armour', x: -4, z: -2, w: 4, d: 3, face: 'e', unit: 'L519' },
      { name: 'Tiger', x: 3, z: 0, w: 3, d: 2.5, face: 'e' },
      { name: 'AGMEITEM', x: 5, z: 2, w: 3, d: 2.5, face: 'e', unit: 'L517' },
      // 左中（3C / 儿童）
      { name: 'TARANIS', x: -18, z: -3, w: 3, d: 2.5, face: 'e', unit: 'L5-S32' },
      { name: 'New Balance KIDS', x: -17, z: -5, w: 3.5, d: 2.5, face: 'e' },
      { name: 'DR KONG', x: -18, z: 4, w: 3, d: 2.5, face: 'e' },
      { name: '学而思', x: -9, z: 7, w: 3, d: 2.5, face: 'e' },
      { name: 'Hape', x: -12, z: 9, w: 3, d: 2.5, face: 'e' },
      { name: '美丽田园', x: -14, z: 10, w: 3.5, d: 2.5, face: 'n', unit: 'L5S14/S15' },
      { name: '极米', x: -6, z: 3, w: 3, d: 2.5, face: 'e', unit: 'L5-S5A' },
      { name: '佳明 GARMIN', x: -3, z: 3, w: 3, d: 2.5, face: 'e', unit: 'L5-S03' },
      { name: '石头科技', x: -8, z: 5, w: 3, d: 2.5, face: 'e', unit: 'L5_M06' },
      { name: 'DeLonghi', x: -1, z: 5, w: 3, d: 2.5, face: 'e', unit: 'L5-M04' },
      { name: 'TINECO', x: -2, z: 7, w: 3, d: 2.5, face: 'n', unit: 'L5-S09' },
      { name: '酷太', x: -4, z: 7, w: 2.5, d: 2, face: 'n' },
      // 下侧（南）
      { name: 'YONEX', x: 4, z: 5, w: 3, d: 2.5, face: 'e' },
      { name: 'Fj\u00e4llr\u00e4ven', x: 2, z: 3, w: 3.5, d: 2.5, face: 'e' },
      { name: 'COLUMBIA', x: 6, z: 7, w: 3.5, d: 3, face: 'n' },
      { name: 'RAPIDO', x: 0, z: 8, w: 3.5, d: 3, face: 'n', unit: 'L515' },
      { name: 'LEVI\u2019S', x: 2, z: 11, w: 3.5, d: 2.5, face: 'n' },
      { name: 'FILA', x: 6, z: 13, w: 3.5, d: 2, face: 'n' },
    ],
    note: 'A 转述的「联想/追觅/oh my head/爱慕儿童/安踏校园/英氏」在本张导览牌上未标注，待 B 的 f5 照片逐张认；禁止凭印象补品牌。',
  },

  // ── 6F 品味（CGV 影城 + 现有 s10）──────────────────────────────
  // 判读要点：CGV 影城在**左侧占一大块**（约 10×14m），不是等宽铺位。
  f6: {
    name: '6F 品味',
    source: 'floor-guide-6f.jpg（2026-11-23 实拍）',
    outline: [
      [-22, -8], [-19, -13], [-14, -12], [-8, -15], [-2, -14], [5, -16],
      [12, -15], [18, -12], [20, -6], [19, 2], [16, 8], [10, 12],
      [3, 13], [-5, 12], [-12, 10], [-18, 6], [-22, 0],
    ],
    atrium: { cx: 5, cz: -3, rx: 7.5, rz: 5 },
    verticals: [
      { type: 'elevator', x: -9, z: -4, label: '1号电梯厅' },
      { type: 'elevator', x: 0, z: 7, label: '2号电梯厅' },
      { type: 'elevator', x: 11, z: -2, label: '3号电梯厅' },
      { type: 'escalator', x: -8, z: -8, label: '扶梯' },
      { type: 'escalator', x: -4, z: -8, label: '扶梯' },
      { type: 'escalator', x: 0, z: -7, label: '扶梯' },
      { type: 'escalator', x: 8, z: -5, label: '扶梯' },
      { type: 'escalator', x: 6, z: 4, label: '扶梯' },
      { type: 'escalator', x: 3, z: 10, label: '扶梯' },
    ],
    shops: [
      // CGV：左侧大块（图上占近四分之一层）
      { name: 'CGV影城', x: -14, z: 2, w: 10, d: 14, face: 'e' },
      { name: '点都德', x: -15, z: -6, w: 4, d: 3, face: 's' },
      { name: 'LILANZ', x: -4, z: -12, w: 4, d: 3, face: 's' },
      { name: 'GXG', x: -3, z: -10, w: 3.5, d: 2.5, face: 's' },
      { name: 'HLA', x: 4, z: -12, w: 3.5, d: 3, face: 's' },
      { name: '沙驰', x: 8, z: -13, w: 3.5, d: 2.5, face: 's', unit: 'L601' },
      { name: 'DQ', x: 0, z: -10, w: 2.5, d: 2, face: 's' },
      { name: 'CALLISTC', x: 13, z: -12, w: 3.5, d: 3, face: 's' },
      { name: 'ZIOZA', x: 16, z: -8, w: 3, d: 3, face: 'w' },
      { name: 'MEILLEUR MOMENT', x: 15, z: -4, w: 4, d: 2.5, face: 'w' },
      { name: 'kb-space', x: 15, z: -1, w: 3, d: 2.5, face: 'w' },
      { name: 'BOY LONDON', x: 12, z: 1, w: 3.5, d: 2.5, face: 'w' },
      { name: 'RED VICUTU', x: -6, z: -4, w: 4, d: 3, face: 'e' },
      { name: '速写', x: 2, z: -5, w: 3, d: 2.5, face: 's' },
      { name: 'JAKET', x: 0, z: 1, w: 3.5, d: 3, face: 'e', unit: 'L624' },
      { name: '白玉串城', x: 3, z: 3, w: 3.5, d: 3, face: 'e' },
      { name: '柳真真', x: 4, z: 6, w: 3, d: 2.5, face: 'e' },
      { name: '梅果', x: 12, z: 3, w: 3, d: 2.5, face: 'w' },
      { name: '苏坦', x: 12, z: 6, w: 3, d: 2.5, face: 'w' },
      { name: 'POPDODO', x: 11, z: 9, w: 3.5, d: 2.5, face: 'w' },
      { name: '嬷冉', x: 2, z: 9, w: 3.5, d: 2.5, face: 'n' },
      { name: '云山季', x: 4, z: 13, w: 3, d: 2, face: 'n' },
      { name: '同仁四季', x: 7, z: 13, w: 3, d: 2, face: 'n' },
      { name: '沪小卤', x: 12, z: 12, w: 3.5, d: 2.5, face: 'n', unit: 'L612+L611' },
      { name: '森舍', x: -7, z: -9, w: 3.5, d: 2.5, face: 's' },
    ],
    note: 'CGV 占左侧大块（约 10×14m），与 stores.json 的 s10 点位一致；旧代码把它做成等宽小方块是主要「不像」原因之一。',
  },

  // ── 7F 珍馐（现有 3 家店：豆捞坊/麻布食堂/犇小喜）──────────────
  f7: {
    name: '7F 珍馐',
    source: 'floor-guide-7f.jpg（2026-11-23 实拍）',
    outline: [
      [-20, -11], [-17, -15], [-9, -14], [-2, -16], [5, -15], [12, -14],
      [18, -11], [20, -4], [19, 3], [16, 9], [10, 13], [2, 14],
      [-6, 13], [-13, 11], [-18, 7], [-20, 0],
    ],
    atrium: { cx: 5, cz: -4, rx: 8, rz: 5 },
    verticals: [
      { type: 'elevator', x: -8, z: -4, label: '1号电梯厅' },
      { type: 'elevator', x: 0, z: 8, label: '2号电梯厅' },
      { type: 'elevator', x: 11, z: -2, label: '3号电梯厅' },
      { type: 'escalator', x: -10, z: -7, label: '扶梯' },
      { type: 'escalator', x: -5, z: -7, label: '扶梯' },
      { type: 'escalator', x: 6, z: -2, label: '扶梯' },
      { type: 'escalator', x: 4, z: 2, label: '扶梯' },
      { type: 'escalator', x: 3, z: 11, label: '扶梯' },
    ],
    shops: [
      { name: '铁板诱惑', x: -14, z: -12, w: 4, d: 3, face: 's', unit: 'L712' },
      { name: 'YEE3', x: -8, z: -12, w: 3.5, d: 3, face: 's', unit: 'L712A' },
      { name: '野果', x: -2, z: -11, w: 3.5, d: 3, face: 's' },
      { name: 'O\u2019EAT', x: 6, z: -12, w: 4, d: 3, face: 's' },
      { name: '卡YO寿喜烧·烤肉', x: -17, z: -9, w: 3.5, d: 3, face: 'e' },
      { name: 'medici', x: -1, z: -8, w: 3.5, d: 2.5, face: 's' },
      { name: '布嬢嬢', x: 16, z: -7, w: 3.5, d: 3, face: 'w', unit: 'L701A' },
      { name: '野山桐', x: 15, z: -3, w: 3.5, d: 3, face: 'w' },
      // 现有 3 家（stores.json f7）
      { name: '豆捞坊', x: -5, z: -5, w: 4, d: 3, face: 'e', unit: 'L709' },
      { name: '麻布食堂 Azabu', x: -5, z: 0, w: 4, d: 3.5, face: 'e', unit: 'L708' },
      { name: '甬江烟火', x: 14, z: 3, w: 3.5, d: 3, face: 'w' },
      { name: '陈麻婆', x: 13, z: 6, w: 3.5, d: 3, face: 'w' },
      { name: '无刺泡泡', x: -2, z: 3, w: 3.5, d: 3, face: 'e', unit: 'L707' },
      { name: '泰香米', x: 14, z: 12, w: 3.5, d: 2.5, face: 'n' },
      { name: '森小喜', x: 9, z: 12, w: 3.5, d: 2.5, face: 'n' },
      { name: '孔部', x: 5, z: 12, w: 3, d: 2.5, face: 'n' },
      { name: '神殿局', x: 0, z: 14, w: 3.5, d: 2.5, face: 'n' },
    ],
    note: '犇小喜（11-16 开业）在 11-23 的导览牌上未找到标注，待现场核；stores.json 仍保留该点位。',
  },

  // ── 8F 样板（先做这层给用户确认格式与精度）──────────────────────
  f8: {
    name: '8F 欢聚',
    source: 'floor-guide-8f.jpg（2026-11-23 实拍）',
    outline: [
      [-21, -13], [-18, -17], [-10, -18], [-4, -17], [2, -19], [9, -18],
      [15, -15], [20, -11], [21, -4], [20, 3], [18, 9], [13, 13],
      [6, 15], [0, 16], [-7, 15], [-14, 13], [-19, 9], [-21, 2], [-22, -5],
    ],
    atrium: { cx: 8, cz: -2, rx: 8.5, rz: 6.2 },
    verticals: [
      { type: 'escalator', x: -9, z: -10, label: '扶梯' },
      { type: 'escalator', x: -5, z: -9, label: '扶梯' },
      { type: 'escalator', x: 4, z: -7, label: '扶梯' },
      { type: 'escalator', x: 11, z: 1, label: '扶梯' },
      { type: 'escalator', x: -6, z: 9, label: '扶梯' },
      { type: 'escalator', x: 5, z: 12, label: '扶梯' },
      { type: 'elevator', x: -7, z: -3, label: '1号电梯厅' },
      { type: 'elevator', x: 0, z: 11, label: '2号电梯厅' },
      { type: 'elevator', x: 15, z: -3, label: '3号电梯厅' },
    ],
    shops: [
      // 上侧（北）
      { name: '千秋', x: -17, z: -12, w: 4, d: 4, face: 's' },
      { name: '江河里', x: -19, z: -7, w: 3.5, d: 4, face: 'e' },
      { name: '小黑土', x: -4, z: -14, w: 4, d: 4, face: 's' },
      { name: '曼玉', x: 8, z: -15, w: 4.5, d: 3.5, face: 's' },
      // 右侧（东）
      { name: '南京大牌档', x: 17, z: -8, w: 4, d: 5, face: 'w' },
      { name: '八楼·春茶臻选', x: 15, z: -2, w: 3.5, d: 3.5, face: 'w' },
      { name: '滨寿司 HAMA-SUSHI', x: 14, z: 4, w: 4, d: 4, face: 'w' },
      { name: '邂罗街', x: 15, z: 9, w: 3.5, d: 3.5, face: 'w' },
      // 下侧（南）
      { name: '爸爸不泡茶', x: 10, z: 13, w: 3.5, d: 3, face: 'n' },
      { name: '朴馆馆', x: 16, z: 12, w: 3.5, d: 3, face: 'n' },
      { name: 'kaolala', x: 8, z: 15, w: 3, d: 2.5, face: 'n' },
      { name: '那时新疆', x: 2, z: 13, w: 3.5, d: 3, face: 'n' },
      { name: '芭砂', x: 0, z: 16, w: 3, d: 2.5, face: 'n' },
      { name: '大叹号边境烤肉', x: -8, z: 14, w: 4, d: 3, face: 'n' },
      // 左侧（西）
      { name: '好彩猪肚鸡', x: -4, z: 10, w: 3.5, d: 3, face: 'e' },
      { name: '虎丫炒鸡', x: -8, z: 8, w: 3.5, d: 3, face: 'e' },
      { name: '兰湘子', x: -14, z: 6, w: 3.5, d: 3.5, face: 'e', unit: 'L8-S3' },
      { name: '食蟹记', x: -12, z: 3, w: 3.5, d: 3.5, face: 'e' },
      { name: '费大厨', x: -6, z: 4, w: 3.5, d: 3.5, face: 'e' },
      { name: '真茶屋', x: -2, z: 6, w: 3, d: 3, face: 'e' },
      { name: '随食铭记九色云', x: -14, z: 0, w: 3.5, d: 3, face: 'e' },
      { name: '鲜阿太海南糟粕醋', x: -14, z: -4, w: 4, d: 3, face: 'e' },
      { name: '太子浓心', x: -16, z: -9, w: 3.5, d: 2.5, face: 's', unit: 'L8-S10' },
      // 中部（中庭边缘）
      { name: '太二酸菜鱼', x: -2, z: -4, w: 4, d: 3.5, face: 's' },
      { name: '果雨吧', x: 2, z: -6, w: 3, d: 2.5, face: 's', unit: 'L809B' },
      { name: '贝塔太空局', x: 2, z: 0, w: 3, d: 3, face: 'e' },
      // 巴奴：导览牌最下方（南侧），与 stores.json 的 f8 一致
      { name: '巴奴毛肚火锅', x: -2, z: 18, w: 5, d: 3, face: 'n' },
    ],
    note: '炉小哥 / 胖哥俩 在导览牌上看不到明确标注（可能被裁切或已调整），待现场补；巴奴按牌面最下方放置。',
  },
};
