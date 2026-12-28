// 自动同步自王者荣耀官网正式服英雄资料库，并结合官方及实战公认摇摆分路校准
// 已严格排除：限时英雄、武则天、嬴政；每个英雄 id (ename) 与官方头像 1:1 严格绑定
export type LaneId = 'clash' | 'jungle' | 'mid' | 'farm' | 'roam';

export interface HeroInfo {
  id: number;
  name: string;
  lanes: LaneId[];
}

export interface LaneMeta {
  id: LaneId;
  label: string;
  shortLabel: string;
}

export const HERO_POOL_EXCLUSION_NOTE = '已排除：限时英雄、武则天、嬴政';

export const ALL_LANES: readonly LaneId[] = [
  'clash',
  'jungle',
  'mid',
  'farm',
  'roam',
] as const;

export const LANE_META: Record<LaneId, LaneMeta> = {
  clash: { id: 'clash', label: '对抗路', shortLabel: '对抗' },
  jungle: { id: 'jungle', label: '打野', shortLabel: '打野' },
  mid: { id: 'mid', label: '中路', shortLabel: '中路' },
  farm: { id: 'farm', label: '发育路', shortLabel: '发育' },
  roam: { id: 'roam', label: '游走', shortLabel: '游走' },
};

export const HERO_POOL: readonly HeroInfo[] = [
  {
    "id": 105,
    "name": "廉颇",
    "lanes": [
      "clash",
      "roam"
    ]
  },
  {
    "id": 106,
    "name": "小乔",
    "lanes": [
      "mid"
    ]
  },
  {
    "id": 107,
    "name": "赵云",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 108,
    "name": "墨子",
    "lanes": [
      "mid",
      "roam",
      "clash"
    ]
  },
  {
    "id": 109,
    "name": "妲己",
    "lanes": [
      "mid"
    ]
  },
  {
    "id": 111,
    "name": "孙尚香",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 112,
    "name": "鲁班七号",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 113,
    "name": "庄周",
    "lanes": [
      "roam",
      "clash"
    ]
  },
  {
    "id": 114,
    "name": "刘禅",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 115,
    "name": "高渐离",
    "lanes": [
      "mid"
    ]
  },
  {
    "id": 116,
    "name": "阿轲",
    "lanes": [
      "jungle"
    ]
  },
  {
    "id": 117,
    "name": "钟无艳",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 118,
    "name": "孙膑",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 119,
    "name": "扁鹊",
    "lanes": [
      "mid"
    ]
  },
  {
    "id": 167,
    "name": "孙悟空",
    "lanes": [
      "jungle"
    ]
  },
  {
    "id": 549,
    "name": "心魔六耳",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 120,
    "name": "白起",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 121,
    "name": "芈月",
    "lanes": [
      "clash",
      "jungle",
      "mid"
    ]
  },
  {
    "id": 123,
    "name": "吕布",
    "lanes": [
      "clash"
    ]
  },
  {
    "id": 124,
    "name": "周瑜",
    "lanes": [
      "mid",
      "clash"
    ]
  },
  {
    "id": 126,
    "name": "夏侯惇",
    "lanes": [
      "clash",
      "roam",
      "jungle"
    ]
  },
  {
    "id": 127,
    "name": "甄姬",
    "lanes": [
      "mid",
      "roam"
    ]
  },
  {
    "id": 128,
    "name": "曹操",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 129,
    "name": "典韦",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 130,
    "name": "宫本武藏",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 131,
    "name": "李白",
    "lanes": [
      "jungle"
    ]
  },
  {
    "id": 132,
    "name": "马可波罗",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 133,
    "name": "狄仁杰",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 134,
    "name": "达摩",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 135,
    "name": "项羽",
    "lanes": [
      "clash",
      "roam"
    ]
  },
  {
    "id": 139,
    "name": "老夫子",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 140,
    "name": "关羽",
    "lanes": [
      "clash",
      "roam"
    ]
  },
  {
    "id": 141,
    "name": "貂蝉",
    "lanes": [
      "mid",
      "clash"
    ]
  },
  {
    "id": 142,
    "name": "安琪拉",
    "lanes": [
      "mid"
    ]
  },
  {
    "id": 144,
    "name": "程咬金",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 146,
    "name": "露娜",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 148,
    "name": "姜子牙",
    "lanes": [
      "mid",
      "roam"
    ]
  },
  {
    "id": 149,
    "name": "刘邦",
    "lanes": [
      "clash",
      "roam"
    ]
  },
  {
    "id": 150,
    "name": "韩信",
    "lanes": [
      "jungle"
    ]
  },
  {
    "id": 152,
    "name": "王昭君",
    "lanes": [
      "mid",
      "roam"
    ]
  },
  {
    "id": 153,
    "name": "兰陵王",
    "lanes": [
      "jungle",
      "roam"
    ]
  },
  {
    "id": 154,
    "name": "花木兰",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 156,
    "name": "张良",
    "lanes": [
      "mid",
      "roam"
    ]
  },
  {
    "id": 157,
    "name": "不知火舞",
    "lanes": [
      "mid"
    ]
  },
  {
    "id": 162,
    "name": "娜可露露",
    "lanes": [
      "jungle"
    ]
  },
  {
    "id": 163,
    "name": "橘右京",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 166,
    "name": "亚瑟",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 168,
    "name": "牛魔",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 169,
    "name": "后羿",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 170,
    "name": "刘备",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 171,
    "name": "张飞",
    "lanes": [
      "roam",
      "clash"
    ]
  },
  {
    "id": 173,
    "name": "李元芳",
    "lanes": [
      "farm",
      "jungle"
    ]
  },
  {
    "id": 174,
    "name": "虞姬",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 175,
    "name": "钟馗",
    "lanes": [
      "roam",
      "mid"
    ]
  },
  {
    "id": 178,
    "name": "杨戬",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 183,
    "name": "雅典娜",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 184,
    "name": "蔡文姬",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 186,
    "name": "太乙真人",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 180,
    "name": "哪吒",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 190,
    "name": "诸葛亮",
    "lanes": [
      "mid",
      "jungle"
    ]
  },
  {
    "id": 192,
    "name": "黄忠",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 191,
    "name": "大乔",
    "lanes": [
      "roam",
      "mid"
    ]
  },
  {
    "id": 187,
    "name": "东皇太一",
    "lanes": [
      "roam",
      "clash"
    ]
  },
  {
    "id": 182,
    "name": "干将莫邪",
    "lanes": [
      "mid"
    ]
  },
  {
    "id": 189,
    "name": "鬼谷子",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 193,
    "name": "铠",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 196,
    "name": "百里守约",
    "lanes": [
      "farm",
      "mid"
    ]
  },
  {
    "id": 195,
    "name": "百里玄策",
    "lanes": [
      "jungle"
    ]
  },
  {
    "id": 194,
    "name": "苏烈",
    "lanes": [
      "roam",
      "clash"
    ]
  },
  {
    "id": 198,
    "name": "梦奇",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 179,
    "name": "女娲",
    "lanes": [
      "mid"
    ]
  },
  {
    "id": 501,
    "name": "明世隐",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 199,
    "name": "公孙离",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 176,
    "name": "杨玉环",
    "lanes": [
      "mid",
      "roam",
      "jungle"
    ]
  },
  {
    "id": 502,
    "name": "裴擒虎",
    "lanes": [
      "jungle"
    ]
  },
  {
    "id": 197,
    "name": "弈星",
    "lanes": [
      "mid",
      "roam"
    ]
  },
  {
    "id": 503,
    "name": "狂铁",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 504,
    "name": "米莱狄",
    "lanes": [
      "mid"
    ]
  },
  {
    "id": 125,
    "name": "元歌",
    "lanes": [
      "clash",
      "mid"
    ]
  },
  {
    "id": 510,
    "name": "孙策",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 137,
    "name": "司马懿",
    "lanes": [
      "jungle",
      "mid"
    ]
  },
  {
    "id": 509,
    "name": "盾山",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 508,
    "name": "伽罗",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 312,
    "name": "沈梦溪",
    "lanes": [
      "mid"
    ]
  },
  {
    "id": 507,
    "name": "李信",
    "lanes": [
      "clash"
    ]
  },
  {
    "id": 513,
    "name": "上官婉儿",
    "lanes": [
      "mid"
    ]
  },
  {
    "id": 515,
    "name": "嫦娥",
    "lanes": [
      "mid",
      "clash",
      "jungle"
    ]
  },
  {
    "id": 511,
    "name": "猪八戒",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 529,
    "name": "盘古",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 505,
    "name": "瑶",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 506,
    "name": "云中君",
    "lanes": [
      "jungle"
    ]
  },
  {
    "id": 522,
    "name": "曜",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 518,
    "name": "马超",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 523,
    "name": "西施",
    "lanes": [
      "mid",
      "roam"
    ]
  },
  {
    "id": 525,
    "name": "鲁班大师",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 524,
    "name": "蒙犽",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 531,
    "name": "镜",
    "lanes": [
      "jungle"
    ]
  },
  {
    "id": 527,
    "name": "蒙恬",
    "lanes": [
      "clash",
      "roam"
    ]
  },
  {
    "id": 533,
    "name": "阿古朵",
    "lanes": [
      "jungle",
      "farm"
    ]
  },
  {
    "id": 536,
    "name": "夏洛特",
    "lanes": [
      "clash"
    ]
  },
  {
    "id": 528,
    "name": "澜",
    "lanes": [
      "jungle"
    ]
  },
  {
    "id": 537,
    "name": "司空震",
    "lanes": [
      "clash",
      "jungle",
      "mid"
    ]
  },
  {
    "id": 155,
    "name": "艾琳",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 538,
    "name": "云缨",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 540,
    "name": "金蝉",
    "lanes": [
      "mid",
      "roam"
    ]
  },
  {
    "id": 542,
    "name": "暃",
    "lanes": [
      "jungle"
    ]
  },
  {
    "id": 534,
    "name": "桑启",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 548,
    "name": "戈娅",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 521,
    "name": "海月",
    "lanes": [
      "mid",
      "clash"
    ]
  },
  {
    "id": 544,
    "name": "赵怀真",
    "lanes": [
      "jungle",
      "clash",
      "roam"
    ]
  },
  {
    "id": 545,
    "name": "莱西奥",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 564,
    "name": "姬小满",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 514,
    "name": "亚连",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 159,
    "name": "朵莉亚",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 563,
    "name": "海诺",
    "lanes": [
      "mid",
      "clash"
    ]
  },
  {
    "id": 519,
    "name": "敖隐",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 517,
    "name": "大司命",
    "lanes": [
      "jungle",
      "clash"
    ]
  },
  {
    "id": 582,
    "name": "元流之子(法师)",
    "lanes": [
      "mid"
    ]
  },
  {
    "id": 581,
    "name": "元流之子(坦克)",
    "lanes": [
      "clash",
      "jungle",
      "roam"
    ]
  },
  {
    "id": 577,
    "name": "少司缘",
    "lanes": [
      "roam",
      "mid"
    ]
  },
  {
    "id": 558,
    "name": "影",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 177,
    "name": "苍",
    "lanes": [
      "farm",
      "jungle"
    ]
  },
  {
    "id": 550,
    "name": "空空儿",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 584,
    "name": "元流之子(射手)",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 151,
    "name": "孙权",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 172,
    "name": "蚩奼",
    "lanes": [
      "clash",
      "jungle"
    ]
  },
  {
    "id": 585,
    "name": "元流之子(辅助)",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 188,
    "name": "大禹",
    "lanes": [
      "roam"
    ]
  },
  {
    "id": 583,
    "name": "元流之子(刺客)",
    "lanes": [
      "jungle"
    ]
  },
  {
    "id": 547,
    "name": "卢雅那",
    "lanes": [
      "farm"
    ]
  },
  {
    "id": 138,
    "name": "王维",
    "lanes": [
      "mid",
      "roam"
    ]
  },
  {
    "id": 646,
    "name": "刀锋宝贝",
    "lanes": [
      "jungle"
    ]
  }
];

export const HERO_MAP: ReadonlyMap<number, HeroInfo> = new Map(
  HERO_POOL.map((hero) => [hero.id, hero])
);

export function getHeroById(id: number): HeroInfo | undefined {
  return HERO_MAP.get(id);
}

export function getHeroesByLane(lane: LaneId, allowMultiLane = true): HeroInfo[] {
  return HERO_POOL.filter((hero) =>
    allowMultiLane ? hero.lanes.includes(lane) : hero.lanes[0] === lane
  );
}

export function isHeroValidForLane(
  hero: HeroInfo,
  lane: LaneId,
  allowMultiLane: boolean
): boolean {
  return allowMultiLane ? hero.lanes.includes(lane) : hero.lanes[0] === lane;
}

export function getHeroAvatarUrl(heroId: number): string {
  return `https://game.gtimg.cn/images/yxzj/img201606/heroimg/${heroId}/${heroId}.jpg`;
}
