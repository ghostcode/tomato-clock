/* ============================================================
   音频资源清单
   路径规则：audios/<分类 id>/<声音 id>.ogg
   ============================================================ */

const SOUND_CATEGORIES = [
  {
    id: 'rain', label: '雨声', sounds: [
      { id: 'bright-rain', name: '明亮雨声' },
      { id: 'dripping-eaves', name: '屋檐滴水' },
      { id: 'drizzle', name: '细雨' },
      { id: 'heavy-rain', name: '大雨' },
      { id: 'heavy-rain-on-glass', name: '雨打玻璃' },
      { id: 'light-rain', name: '小雨' },
      { id: 'light-rain-with-wind', name: '微风细雨' },
      { id: 'rain-on-awning', name: '雨打雨棚' },
      { id: 'rain-on-car-roof', name: '雨打车顶' },
      { id: 'rain-on-ceiling', name: '雨打屋顶' },
      { id: 'rain-on-eaves', name: '雨打屋檐' },
      { id: 'rain-on-empty-street', name: '空街雨声' },
      { id: 'rain-on-leaves', name: '雨打树叶' },
      { id: 'rain-on-raincoat', name: '雨打雨衣' },
      { id: 'rain-on-tent', name: '雨打帐篷' },
      { id: 'rain-on-umbrella', name: '雨打雨伞' },
      { id: 'rain-on-windowsill', name: '雨打窗台' },
      { id: 'rain-on-wooden-house', name: '雨打木屋' },
      { id: 'rain-while-driving', name: '行车听雨' },
      { id: 'streaming-rain', name: '连绵雨声' },
      { id: 'thunderstorm', name: '雷暴' }
    ]
  },
  {
    id: 'nature', label: '自然', sounds: [
      { id: 'campfire', name: '篝火' },
      { id: 'droplets', name: '水滴' },
      { id: 'field', name: '田野' },
      { id: 'howling-wind', name: '呼啸风声' },
      { id: 'jungle', name: '丛林' },
      { id: 'lake', name: '湖泊' },
      { id: 'river', name: '河流' },
      { id: 'summer-night-insects', name: '夏夜虫鸣' },
      { id: 'walk-in-snow', name: '踏雪' },
      { id: 'walk-on-gravel', name: '踩碎石' },
      { id: 'walk-on-leaves', name: '踩落叶' },
      { id: 'waterfall', name: '瀑布' },
      { id: 'waves', name: '海浪' },
      { id: 'wind', name: '风声' },
      { id: 'wind-in-trees', name: '林中微风' }
    ]
  },
  {
    id: 'animals', label: '动物', sounds: [
      { id: 'beehive', name: '蜂巢' },
      { id: 'birds', name: '鸟鸣' },
      { id: 'cat-purring', name: '猫呼噜' },
      { id: 'chickens', name: '鸡叫' },
      { id: 'cows', name: '牛叫' },
      { id: 'crickets', name: '蟋蟀' },
      { id: 'crows', name: '乌鸦' },
      { id: 'dog-barking', name: '狗吠' },
      { id: 'frog', name: '青蛙' },
      { id: 'horse-gallop', name: '马蹄' },
      { id: 'owl', name: '猫头鹰' },
      { id: 'seagulls', name: '海鸥' },
      { id: 'sheep', name: '羊叫' },
      { id: 'whale', name: '鲸鱼' },
      { id: 'wolf', name: '狼嚎' },
      { id: 'woodpecker', name: '啄木鸟' }
    ]
  },
  {
    id: 'places', label: '场所', sounds: [
      { id: 'airport', name: '机场' },
      { id: 'cafe', name: '咖啡厅' },
      { id: 'carousel', name: '旋转木马' },
      { id: 'church', name: '教堂' },
      { id: 'construction-site', name: '工地' },
      { id: 'crowded-bar', name: '喧闹酒吧' },
      { id: 'kitchen', name: '厨房' },
      { id: 'laboratory', name: '实验室' },
      { id: 'laundry-room', name: '洗衣房' },
      { id: 'library', name: '图书馆' },
      { id: 'night-village', name: '夜晚村庄' },
      { id: 'office', name: '办公室' },
      { id: 'restaurant', name: '餐厅' },
      { id: 'subway-station', name: '地铁站' },
      { id: 'supermarket', name: '超市' },
      { id: 'temple', name: '寺庙' },
      { id: 'underwater', name: '水下' }
    ]
  },
  {
    id: 'things', label: '生活', sounds: [
      { id: 'boiling-water', name: '沸水' },
      { id: 'bubbles', name: '气泡' },
      { id: 'ceiling-fan', name: '吊扇' },
      { id: 'clock', name: '时钟' },
      { id: 'daydream', name: '白日梦' },
      { id: 'dryer', name: '烘干机' },
      { id: 'ear-cleaning-1', name: '掏耳朵 1' },
      { id: 'ear-cleaning-2', name: '掏耳朵 2' },
      { id: 'elegant-piano', name: '优雅钢琴' },
      { id: 'fan', name: '风扇' },
      { id: 'guitar', name: '吉他' },
      { id: 'guzheng', name: '古筝' },
      { id: 'keyboard', name: '键盘' },
      { id: 'light-piano', name: '轻柔钢琴' },
      { id: 'meditation-harp', name: '冥想竖琴' },
      { id: 'morse-code', name: '摩尔斯电码' },
      { id: 'paper', name: '翻纸' },
      { id: 'singing-bowl', name: '颂钵' },
      { id: 'slide-projector', name: '幻灯机' },
      { id: 'tuning-radio', name: '调收音机' },
      { id: 'typewriter', name: '打字机' },
      { id: 'vinyl-effect', name: '黑胶唱片' },
      { id: 'washing-machine', name: '洗衣机' },
      { id: 'wind-chimes', name: '风铃' },
      { id: 'windshield-wipers', name: '雨刷' }
    ]
  },
  {
    id: 'urban', label: '城市', sounds: [
      { id: 'ambulance-siren', name: '救护车' },
      { id: 'busy-street', name: '繁忙街道' },
      { id: 'crowd', name: '人群' },
      { id: 'fireworks', name: '烟花' },
      { id: 'highway', name: '高速公路' },
      { id: 'road', name: '道路' },
      { id: 'traffic', name: '交通' }
    ]
  },
  {
    id: 'transport', label: '交通', sounds: [
      { id: 'airplane', name: '飞机' },
      { id: 'inside-a-train', name: '列车内' },
      { id: 'rowing-boat', name: '划船' },
      { id: 'sailboat', name: '帆船' },
      { id: 'submarine', name: '潜艇' },
      { id: 'train', name: '火车' }
    ]
  },
  {
    id: 'noise', label: '噪音', sounds: [
      { id: 'brown-noise', name: '棕噪音' },
      { id: 'eating-chips', name: '吃薯片' },
      { id: 'piano', name: '钢琴' },
      { id: 'pink-noise', name: '粉红噪音' },
      { id: 'study', name: '学习' },
      { id: 'white-noise', name: '白噪音' }
    ]
  }
];

// 旧版合成音效 id → 新音频 [分类, 声音] 的兼容映射
const LEGACY_SOUND_MAP = {
  rain:       ['rain', 'light-rain'],
  cafe:       ['places', 'cafe'],
  whitenoise: ['noise', 'white-noise'],
  pinknoise:  ['noise', 'pink-noise'],
  brownnoise: ['noise', 'brown-noise'],
  ocean:      ['nature', 'waves'],
  fire:       ['nature', 'campfire'],
  forest:     ['nature', 'jungle']
};
