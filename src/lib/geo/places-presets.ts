export type GeoSuggestion = {
  name: string;
  subtitle: string;
  latitude: number;
  longitude: number;
  emoji: string;
  province?: string;
  country?: string;
};

type PresetEntry = GeoSuggestion & { keywords?: string[] };

export const PRESET_PLACES: PresetEntry[] = [
  // 中国热门浪漫城市与景点
  { name: "北京", subtitle: "中国 · 北京市", latitude: 39.9042, longitude: 116.4074, emoji: "🏛️", province: "北京市", country: "China", keywords: ["beijing", "故宫", "长城", "天安门"] },
  { name: "上海", subtitle: "中国 · 上海市", latitude: 31.2304, longitude: 121.4737, emoji: "🌃", province: "上海市", country: "China", keywords: ["shanghai", "外滩", "东方明珠"] },
  { name: "上海迪士尼", subtitle: "中国 · 上海市浦东新区", latitude: 31.144, longitude: 121.657, emoji: "🏰", province: "上海市", country: "China", keywords: ["disney", "迪士尼"] },
  { name: "广州", subtitle: "中国 · 广东省", latitude: 23.1291, longitude: 113.2644, emoji: "🌃", province: "广东省", country: "China", keywords: ["guangzhou", "小蛮腰", "长隆"] },
  { name: "深圳", subtitle: "中国 · 广东省", latitude: 22.5431, longitude: 114.0579, emoji: "🌃", province: "广东省", country: "China", keywords: ["shenzhen", "大梅沙", "世界之窗"] },
  { name: "杭州", subtitle: "中国 · 浙江省", latitude: 30.2741, longitude: 120.1551, emoji: "🌸", province: "浙江省", country: "China", keywords: ["hangzhou", "西湖", "灵隐寺"] },
  { name: "西湖", subtitle: "中国 · 浙江省杭州市", latitude: 30.2431, longitude: 120.1489, emoji: "🌸", province: "浙江省", country: "China", keywords: ["west lake", "断桥"] },
  { name: "南京", subtitle: "中国 · 江苏省", latitude: 32.0603, longitude: 118.7969, emoji: "🏛️", province: "江苏省", country: "China", keywords: ["nanjing", "夫子庙", "玄武湖", "梧桐"] },
  { name: "苏州", subtitle: "中国 · 江苏省", latitude: 31.2989, longitude: 120.5853, emoji: "🌸", province: "江苏省", country: "China", keywords: ["suzhou", "平江路", "拙政园", "金鸡湖"] },
  { name: "成都", subtitle: "中国 · 四川省", latitude: 30.5728, longitude: 104.0668, emoji: "🍜", province: "四川省", country: "China", keywords: ["chengdu", "太古里", "大熊猫", "春熙路"] },
  { name: "重庆", subtitle: "中国 · 重庆市", latitude: 29.563, longitude: 106.5516, emoji: "🌃", province: "重庆市", country: "China", keywords: ["chongqing", "洪崖洞", "解放碑", "火锅"] },
  { name: "大理", subtitle: "中国 · 云南省", latitude: 25.6065, longitude: 100.2676, emoji: "🏔️", province: "云南省", country: "China", keywords: ["dali", "洱海", "苍山", "双廊"] },
  { name: "洱海", subtitle: "中国 · 云南省大理", latitude: 25.79, longitude: 100.19, emoji: "🏖️", province: "云南省", country: "China", keywords: ["erhai", "s湾"] },
  { name: "丽江", subtitle: "中国 · 云南省", latitude: 26.8721, longitude: 100.2299, emoji: "🏔️", province: "云南省", country: "China", keywords: ["lijiang", "玉龙雪山", "束河"] },
  { name: "昆明", subtitle: "中国 · 云南省", latitude: 24.8801, longitude: 102.8329, emoji: "🌸", province: "云南省", country: "China", keywords: ["kunming", "滇池"] },
  { name: "香格里拉", subtitle: "中国 · 云南省", latitude: 27.8269, longitude: 99.7069, emoji: "🏔️", province: "云南省", country: "China", keywords: ["shangri-la", "梅里雪山"] },
  { name: "西双版纳", subtitle: "中国 · 云南省", latitude: 22.0077, longitude: 100.7979, emoji: "🌴", province: "云南省", country: "China", keywords: ["banna", "星光夜市"] },
  { name: "三亚", subtitle: "中国 · 海南省", latitude: 18.2528, longitude: 109.5119, emoji: "🏖️", province: "海南省", country: "China", keywords: ["sanya", "亚龙湾", "蜈支洲岛", "后海"] },
  { name: "海口", subtitle: "中国 · 海南省", latitude: 20.044, longitude: 110.1999, emoji: "🏖️", province: "海南省", country: "China", keywords: ["haikou"] },
  { name: "万宁", subtitle: "中国 · 海南省", latitude: 18.7962, longitude: 110.3887, emoji: "🏖️", province: "海南省", country: "China", keywords: ["wanning", "日月湾"] },
  { name: "厦门", subtitle: "中国 · 福建省", latitude: 24.4798, longitude: 118.0894, emoji: "🏖️", province: "福建省", country: "China", keywords: ["xiamen", "鼓浪屿", "环岛路", "曾厝垵"] },
  { name: "福州", subtitle: "中国 · 福建省", latitude: 26.0745, longitude: 119.2965, emoji: "🏛️", province: "福建省", country: "China", keywords: ["fuzhou", "三坊七巷", "平潭"] },
  { name: "泉州", subtitle: "中国 · 福建省", latitude: 24.8741, longitude: 118.6757, emoji: "🏛️", province: "福建省", country: "China", keywords: ["quanzhou", "簪花", "西街"] },
  { name: "青岛", subtitle: "中国 · 山东省", latitude: 36.0671, longitude: 120.3826, emoji: "🏖️", province: "山东省", country: "China", keywords: ["qingdao", "栈桥", "小麦岛", "八大关"] },
  { name: "威海", subtitle: "中国 · 山东省", latitude: 37.5131, longitude: 122.1204, emoji: "🏖️", province: "山东省", country: "China", keywords: ["weihai", "火炬八街", "布鲁威斯"] },
  { name: "烟台", subtitle: "中国 · 山东省", latitude: 37.4638, longitude: 121.4479, emoji: "🏖️", province: "山东省", country: "China", keywords: ["yantai", "养马岛"] },
  { name: "济南", subtitle: "中国 · 山东省", latitude: 36.6512, longitude: 117.12, emoji: "🌸", province: "山东省", country: "China", keywords: ["jinan", "趵突泉", "大明湖"] },
  { name: "西安", subtitle: "中国 · 陕西省", latitude: 34.3416, longitude: 108.9398, emoji: "🏛️", province: "陕西省", country: "China", keywords: ["xian", "大唐不夜城", "兵马俑", "钟楼"] },
  { name: "长沙", subtitle: "中国 · 湖南省", latitude: 28.2282, longitude: 112.9388, emoji: "🍜", province: "湖南省", country: "China", keywords: ["changsha", "橘子洲", "五一广场", "茶颜悦色"] },
  { name: "张家界", subtitle: "中国 · 湖南省", latitude: 29.1171, longitude: 110.4792, emoji: "🏔️", province: "湖南省", country: "China", keywords: ["zhangjiajie", "天门山"] },
  { name: "凤凰古城", subtitle: "中国 · 湖南省", latitude: 27.9483, longitude: 109.5993, emoji: "🏛️", province: "湖南省", country: "China", keywords: ["fenghuang"] },
  { name: "武汉", subtitle: "中国 · 湖北省", latitude: 30.5928, longitude: 114.3055, emoji: "🌸", province: "湖北省", country: "China", keywords: ["wuhan", "黄鹤楼", "武大樱花", "东湖"] },
  { name: "桂林", subtitle: "中国 · 广西壮族自治区", latitude: 25.2736, longitude: 110.29, emoji: "🏔️", province: "广西壮族自治区", country: "China", keywords: ["guilin", "阳朔", "漓江"] },
  { name: "北海", subtitle: "中国 · 广西壮族自治区", latitude: 21.4813, longitude: 109.1202, emoji: "🏖️", province: "广西壮族自治区", country: "China", keywords: ["beihai", "涠洲岛", "银滩"] },
  { name: "南宁", subtitle: "中国 · 广西壮族自治区", latitude: 22.817, longitude: 108.3665, emoji: "🍜", province: "广西壮族自治区", country: "China", keywords: ["nanning"] },
  { name: "哈尔滨", subtitle: "中国 · 黑龙江省", latitude: 45.8038, longitude: 126.5349, emoji: "❄️", province: "黑龙江省", country: "China", keywords: ["harbin", "冰雪大世界", "中央大街", "索菲亚"] },
  { name: "长白山", subtitle: "中国 · 吉林省", latitude: 42.006, longitude: 128.055, emoji: "🏔️", province: "吉林省", country: "China", keywords: ["changbaishan", "天池", "延吉"] },
  { name: "延吉", subtitle: "中国 · 吉林省", latitude: 42.8913, longitude: 129.5089, emoji: "🍜", province: "吉林省", country: "China", keywords: ["yanji"] },
  { name: "长春", subtitle: "中国 · 吉林省", latitude: 43.8171, longitude: 125.3235, emoji: "🚂", province: "吉林省", country: "China", keywords: ["changchun"] },
  { name: "大连", subtitle: "中国 · 辽宁省", latitude: 38.914, longitude: 121.6147, emoji: "🏖️", province: "辽宁省", country: "China", keywords: ["dalian", "星海广场", "跨海大桥"] },
  { name: "沈阳", subtitle: "中国 · 辽宁省", latitude: 41.8057, longitude: 123.4315, emoji: "🏛️", province: "辽宁省", country: "China", keywords: ["shenyang"] },
  { name: "天津", subtitle: "中国 · 天津市", latitude: 39.0842, longitude: 117.2009, emoji: "🎡", province: "天津市", country: "China", keywords: ["tianjin", "天津之眼", "五大道"] },
  { name: "阿那亚", subtitle: "中国 · 河北省秦皇岛", latitude: 39.779, longitude: 119.442, emoji: "🏖️", province: "河北省", country: "China", keywords: ["aranya", "孤独图书馆", "秦皇岛", "北戴河"] },
  { name: "石家庄", subtitle: "中国 · 河北省", latitude: 38.0428, longitude: 114.5149, emoji: "📍", province: "河北省", country: "China", keywords: ["shijiazhuang"] },
  { name: "太原", subtitle: "中国 · 山西省", latitude: 37.8706, longitude: 112.5489, emoji: "🏛️", province: "山西省", country: "China", keywords: ["taiyuan", "大同", "平遥"] },
  { name: "呼伦贝尔", subtitle: "中国 · 内蒙古自治区", latitude: 49.2153, longitude: 119.7581, emoji: "🏔️", province: "内蒙古自治区", country: "China", keywords: ["草原", "呼和浩特"] },
  { name: "呼和浩特", subtitle: "中国 · 内蒙古自治区", latitude: 40.8424, longitude: 111.7492, emoji: "🏔️", province: "内蒙古自治区", country: "China", keywords: ["hohhot"] },
  { name: "郑州", subtitle: "中国 · 河南省", latitude: 34.7466, longitude: 113.6253, emoji: "🏛️", province: "河南省", country: "China", keywords: ["zhengzhou", "洛阳", "开封", "老君山"] },
  { name: "洛阳", subtitle: "中国 · 河南省", latitude: 34.6197, longitude: 112.454, emoji: "🌸", province: "河南省", country: "China", keywords: ["luoyang", "龙门石窟", "牡丹"] },
  { name: "合肥", subtitle: "中国 · 安徽省", latitude: 31.8206, longitude: 117.2272, emoji: "📍", province: "安徽省", country: "China", keywords: ["hefei"] },
  { name: "黄山", subtitle: "中国 · 安徽省", latitude: 30.133, longitude: 118.166, emoji: "🏔️", province: "安徽省", country: "China", keywords: ["huangshan", "宏村", "西递"] },
  { name: "景德镇", subtitle: "中国 · 江西省", latitude: 29.2688, longitude: 117.1784, emoji: "☕", province: "江西省", country: "China", keywords: ["jingdezhen", "陶溪川"] },
  { name: "南昌", subtitle: "中国 · 江西省", latitude: 28.6829, longitude: 115.8582, emoji: "🌃", province: "江西省", country: "China", keywords: ["nanchang", "滕王阁", "婺源"] },
  { name: "贵阳", subtitle: "中国 · 贵州省", latitude: 26.647, longitude: 106.6302, emoji: "🍜", province: "贵州省", country: "China", keywords: ["guiyang", "黄果树", "千户苗寨"] },
  { name: "九寨沟", subtitle: "中国 · 四川省", latitude: 33.26, longitude: 103.918, emoji: "🏔️", province: "四川省", country: "China", keywords: ["jiuzhaigou", "川西", "稻城亚丁"] },
  { name: "拉萨", subtitle: "中国 · 西藏自治区", latitude: 29.6525, longitude: 91.1721, emoji: "🏔️", province: "西藏自治区", country: "China", keywords: ["lhasa", "布达拉宫", "林芝", "纳木错"] },
  { name: "兰州", subtitle: "中国 · 甘肃省", latitude: 36.0611, longitude: 103.8343, emoji: "🍜", province: "甘肃省", country: "China", keywords: ["lanzhou", "甘南"] },
  { name: "敦煌", subtitle: "中国 · 甘肃省", latitude: 40.1421, longitude: 94.6619, emoji: "🏔️", province: "甘肃省", country: "China", keywords: ["dunhuang", "莫高窟", "鸣沙山", "月牙泉"] },
  { name: "西宁", subtitle: "中国 · 青海省", latitude: 36.6171, longitude: 101.7782, emoji: "🏔️", province: "青海省", country: "China", keywords: ["xining", "青海湖", "茶卡盐湖"] },
  { name: "银川", subtitle: "中国 · 宁夏回族自治区", latitude: 38.4872, longitude: 106.2309, emoji: "🏔️", province: "宁夏回族自治区", country: "China", keywords: ["yinchuan", "沙坡头"] },
  { name: "乌鲁木齐", subtitle: "中国 · 新疆维吾尔自治区", latitude: 43.8256, longitude: 87.6168, emoji: "🏔️", province: "新疆维吾尔自治区", country: "China", keywords: ["urumqi", "天山"] },
  { name: "伊犁", subtitle: "中国 · 新疆维吾尔自治区", latitude: 43.9168, longitude: 81.3241, emoji: "🌸", province: "新疆维吾尔自治区", country: "China", keywords: ["yili", "赛里木湖", "那拉提", "喀纳斯", "阿勒泰"] },
  { name: "阿勒泰", subtitle: "中国 · 新疆维吾尔自治区", latitude: 47.8449, longitude: 88.1412, emoji: "🏔️", province: "新疆维吾尔自治区", country: "China", keywords: ["altay", "禾木", "喀纳斯"] },
  { name: "珠海", subtitle: "中国 · 广东省", latitude: 22.271, longitude: 113.5767, emoji: "🏖️", province: "广东省", country: "China", keywords: ["zhuhai", "情侣路", "长隆海洋王国"] },
  { name: "汕头", subtitle: "中国 · 广东省", latitude: 23.3541, longitude: 116.682, emoji: "🍜", province: "广东省", country: "China", keywords: ["shantou", "南澳岛", "潮汕"] },
  { name: "香港", subtitle: "中国 · 香港特别行政区", latitude: 22.3193, longitude: 114.1694, emoji: "🌃", province: "香港特别行政区", country: "China", keywords: ["hong kong", "维多利亚港", "太平山", "香港迪士尼"] },
  { name: "澳门", subtitle: "中国 · 澳门特别行政区", latitude: 22.1987, longitude: 113.5439, emoji: "🏰", province: "澳门特别行政区", country: "China", keywords: ["macau", "大三巴", "威尼斯人"] },
  { name: "台北", subtitle: "中国 · 台湾省", latitude: 25.033, longitude: 121.5654, emoji: "🌃", province: "台湾省", country: "China", keywords: ["taipei", "101", "九份", "垦丁", "花莲"] },
  { name: "垦丁", subtitle: "中国 · 台湾省", latitude: 21.945, longitude: 120.798, emoji: "🏖️", province: "台湾省", country: "China", keywords: ["kenting"] },
  { name: "宁波", subtitle: "中国 · 浙江省", latitude: 29.8683, longitude: 121.544, emoji: "🏖️", province: "浙江省", country: "China", keywords: ["ningbo", "舟山", "东极岛", "枸杞岛"] },
  { name: "无锡", subtitle: "中国 · 江苏省", latitude: 31.4912, longitude: 120.3119, emoji: "🌸", province: "江苏省", country: "China", keywords: ["wuxi", "鼋头渚"] },
  { name: "扬州", subtitle: "中国 · 江苏省", latitude: 32.3942, longitude: 119.4129, emoji: "🌸", province: "江苏省", country: "China", keywords: ["yangzhou", "瘦西湖"] },

  // 国际浪漫旅行目的地
  { name: "东京", subtitle: "日本 · 关东", latitude: 35.6762, longitude: 139.6503, emoji: "🗼", country: "Japan", keywords: ["tokyo", "涩谷", "富士山", "镰仓"] },
  { name: "京都", subtitle: "日本 · 关西", latitude: 35.0116, longitude: 135.7681, emoji: "🌸", country: "Japan", keywords: ["kyoto", "清水寺", "岚山", "鸭川"] },
  { name: "大阪", subtitle: "日本 · 关西", latitude: 34.6937, longitude: 135.5023, emoji: "🎡", country: "Japan", keywords: ["osaka", "环球影城", "道顿堀"] },
  { name: "北海道", subtitle: "日本 · 札幌/小樽", latitude: 43.0618, longitude: 141.3545, emoji: "❄️", country: "Japan", keywords: ["hokkaido", "札幌", "小樽", "函馆"] },
  { name: "冲绳", subtitle: "日本 · 那霸", latitude: 26.2124, longitude: 127.6809, emoji: "🏖️", country: "Japan", keywords: ["okinawa"] },
  { name: "首尔", subtitle: "韩国", latitude: 37.5665, longitude: 126.978, emoji: "🌃", country: "South Korea", keywords: ["seoul", "南山塔", "弘大", "明洞"] },
  { name: "济州岛", subtitle: "韩国", latitude: 33.4996, longitude: 126.5312, emoji: "🏖️", country: "South Korea", keywords: ["jeju", "牛岛"] },
  { name: "釜山", subtitle: "韩国", latitude: 35.1796, longitude: 129.0756, emoji: "🏖️", country: "South Korea", keywords: ["busan", "海云台"] },
  { name: "曼谷", subtitle: "泰国", latitude: 13.7563, longitude: 100.5018, emoji: "🍜", country: "Thailand", keywords: ["bangkok"] },
  { name: "清迈", subtitle: "泰国", latitude: 18.7883, longitude: 98.9853, emoji: "☕", country: "Thailand", keywords: ["chiang mai"] },
  { name: "普吉岛", subtitle: "泰国", latitude: 7.8804, longitude: 98.3923, emoji: "🏖️", country: "Thailand", keywords: ["phuket"] },
  { name: "新加坡", subtitle: "新加坡", latitude: 1.3521, longitude: 103.8198, emoji: "🎡", country: "Singapore", keywords: ["singapore", "圣淘沙", "滨海湾"] },
  { name: "吉隆坡", subtitle: "马来西亚", latitude: 3.139, longitude: 101.6869, emoji: "🌃", country: "Malaysia", keywords: ["kuala lumpur", "仙本那"] },
  { name: "巴厘岛", subtitle: "印度尼西亚", latitude: -8.4095, longitude: 115.1889, emoji: "🏖️", country: "Indonesia", keywords: ["bali"] },
  { name: "马尔代夫", subtitle: "马尔代夫", latitude: 3.2028, longitude: 73.2207, emoji: "🏖️", country: "Maldives", keywords: ["maldives"] },
  { name: "巴黎", subtitle: "法国", latitude: 48.8566, longitude: 2.3522, emoji: "🏰", country: "France", keywords: ["paris", "埃菲尔铁塔", "塞纳河", "卢浮宫"] },
  { name: "伦敦", subtitle: "英国", latitude: 51.5072, longitude: -0.1276, emoji: "🎡", country: "United Kingdom", keywords: ["london", "伦敦眼", "大本钟"] },
  { name: "罗马", subtitle: "意大利", latitude: 41.9028, longitude: 12.4964, emoji: "🏛️", country: "Italy", keywords: ["rome", "斗兽场", "威尼斯", "佛罗伦萨"] },
  { name: "威尼斯", subtitle: "意大利", latitude: 45.4408, longitude: 12.3155, emoji: "⛵", country: "Italy", keywords: ["venice"] },
  { name: "巴塞罗那", subtitle: "西班牙", latitude: 41.3874, longitude: 2.1686, emoji: "🏛️", country: "Spain", keywords: ["barcelona", "圣家堂"] },
  { name: "圣托里尼", subtitle: "希腊", latitude: 36.3932, longitude: 25.4615, emoji: "🏖️", country: "Greece", keywords: ["santorini", "爱琴海"] },
  { name: "瑞士因特拉肯", subtitle: "瑞士 · 少女峰", latitude: 46.6863, longitude: 7.8632, emoji: "🏔️", country: "Switzerland", keywords: ["switzerland", "瑞士", "苏黎世", "琉森", "少女峰"] },
  { name: "冰岛雷克雅未克", subtitle: "冰岛 · 极光", latitude: 64.1466, longitude: -21.9426, emoji: "🌌", country: "Iceland", keywords: ["iceland", "冰岛", "极光"] },
  { name: "特罗姆瑟", subtitle: "挪威 · 极光", latitude: 69.6492, longitude: 18.9553, emoji: "🌌", country: "Norway", keywords: ["tromso", "挪威", "极光"] },
  { name: "布拉格", subtitle: "捷克", latitude: 50.0755, longitude: 14.4378, emoji: "🏰", country: "Czechia", keywords: ["prague"] },
  { name: "阿姆斯特丹", subtitle: "荷兰", latitude: 52.3676, longitude: 4.9041, emoji: "🌸", country: "Netherlands", keywords: ["amsterdam"] },
  { name: "伊斯坦布尔", subtitle: "土耳其", latitude: 41.0082, longitude: 28.9784, emoji: "🎈", country: "Turkey", keywords: ["istanbul", "卡帕多奇亚", "热气球"] },
  { name: "迪拜", subtitle: "阿联酋", latitude: 25.2048, longitude: 55.2708, emoji: "🌃", country: "United Arab Emirates", keywords: ["dubai"] },
  { name: "悉尼", subtitle: "澳大利亚", latitude: -33.8688, longitude: 151.2093, emoji: "🏖️", country: "Australia", keywords: ["sydney", "歌剧院"] },
  { name: "墨尔本", subtitle: "澳大利亚", latitude: -37.8136, longitude: 144.9631, emoji: "☕", country: "Australia", keywords: ["melbourne", "大洋路"] },
  { name: "皇后镇", subtitle: "新西兰", latitude: -45.0312, longitude: 168.6626, emoji: "🏔️", country: "New Zealand", keywords: ["queenstown", "新西兰"] },
  { name: "纽约", subtitle: "美国", latitude: 40.7128, longitude: -74.006, emoji: "🌃", country: "United States of America", keywords: ["new york", "曼哈顿", "时代广场"] },
  { name: "洛杉矶", subtitle: "美国", latitude: 34.0522, longitude: -118.2437, emoji: "🎡", country: "United States of America", keywords: ["los angeles", "加州", "好莱坞"] },
  { name: "旧金山", subtitle: "美国", latitude: 37.7749, longitude: -122.4194, emoji: "🌉", country: "United States of America", keywords: ["san francisco", "金门大桥"] },
  { name: "夏威夷", subtitle: "美国", latitude: 21.3069, longitude: -157.8583, emoji: "🏖️", country: "United States of America", keywords: ["hawaii", "檀香山"] },
  { name: "温哥华", subtitle: "加拿大", latitude: 49.2827, longitude: -123.1207, emoji: "🏔️", country: "Canada", keywords: ["vancouver", "班夫"] },
];

export function searchPresetPlaces(query: string, limit = 6): GeoSuggestion[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored: Array<{ item: GeoSuggestion; score: number }> = [];
  for (const p of PRESET_PLACES) {
    const name = p.name.toLowerCase();
    const sub = p.subtitle.toLowerCase();
    const kws = (p.keywords ?? []).map((k) => k.toLowerCase());
    let score = 0;
    if (name === q) score = 100;
    else if (name.startsWith(q)) score = 85;
    else if (name.includes(q)) score = 70;
    else if (q.includes(name) && name.length >= 2) score = 68;
    else if (kws.some((k) => k === q)) score = 75;
    else if (kws.some((k) => k.includes(q) || (k.length >= 2 && q.includes(k)))) score = 60;
    else if (sub.includes(q)) score = 45;
    if (score > 0) {
      scored.push({
        score,
        item: {
          name: p.name,
          subtitle: p.subtitle,
          latitude: p.latitude,
          longitude: p.longitude,
          emoji: p.emoji,
          province: p.province,
          country: p.country,
        },
      });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}

export function shortProvinceName(full: string): string {
  return full
    .replace(/特别行政区$/, "")
    .replace(/维吾尔自治区$|回族自治区$|壮族自治区$|自治区$/, "")
    .replace(/[省市]$/, "");
}

/** Ray-casting point-in-ring test for [lng, lat] */
export function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInRings(lng: number, lat: number, rings: number[][][]): boolean {
  for (const ring of rings) {
    if (pointInRing(lng, lat, ring)) return true;
  }
  return false;
}

/** Match a place name to a Chinese province full name as fallback when unpinned */
export function inferProvinceFromName(placeName: string, provinceNames: string[]): string | null {
  const lower = placeName.trim().toLowerCase();
  if (!lower) return null;
  for (const full of provinceNames) {
    const short = shortProvinceName(full);
    if (short && (lower.includes(short.toLowerCase()) || lower.includes(full.toLowerCase()))) {
      return full;
    }
  }
  for (const p of PRESET_PLACES) {
    if (!p.province) continue;
    if (lower.includes(p.name.toLowerCase()) || (p.keywords ?? []).some((k) => lower.includes(k.toLowerCase()))) {
      return p.province;
    }
  }
  return null;
}

/** Haversine distance in km */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const h = s1 * s1 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * s2 * s2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Build a gentle curved quadratic arc between two [lng, lat] points */
export function buildCurvedArc(
  from: [number, number],
  to: [number, number],
  steps = 36
): [number, number][] {
  const [x1, y1] = from;
  let [x2, y2] = to;
  // Shortest longitude wrap
  if (x2 - x1 > 180) x2 -= 360;
  else if (x2 - x1 < -180) x2 += 360;

  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.01) return [from, to];

  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  // Curve slightly poleward/upward for graceful flight arc aesthetics
  const bend = Math.min(dist * 0.22, 16);
  const nx = -dy / dist;
  const ny = dx / dist;
  // Prefer arching northward (positive latitude offset) when mostly horizontal
  const sign = ny >= 0 ? 1 : -1;
  const cx = mx + nx * bend * sign * 0.4;
  const cy = Math.max(-80, Math.min(82, my + Math.abs(ny) * bend + 0.15 * dist * 0.2));

  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const inv = 1 - t;
    const lng = inv * inv * x1 + 2 * inv * t * cx + t * t * x2;
    const lat = inv * inv * y1 + 2 * inv * t * cy + t * t * y2;
    pts.push([lng, lat]);
  }
  return pts;
}
