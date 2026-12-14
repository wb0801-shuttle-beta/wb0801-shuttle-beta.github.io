// Playing populations, not real-world quotas or country bonuses. The four
// playable origins need domestic singles and doubles fields at launch.
export const federations=[
  ['MYS','马来西亚',8,'槟城海风','陈 许 黄 林 郑 郭 张 梁','欣怡 琪恩 雯萱 佩珊 伊宁 思敏 晓岚 家仪','子健 伟翔 俊杰 豪杰 志远 凯文 皓扬 伊凡'],
  ['CHN','中国',8,'江南青锋','邱 赵 吴 周 孙 徐 李 沈','子涵 梁溪 可人 雨晴 云舒 清和 晓悦 芊芊','浩然 远航 旭东 之恒 天成 佳宁 明宇 一鸣'],
  ['SGP','新加坡',8,'狮城银翼','罗 汤 钟 许 吕 杨 蔡 胡','嘉悦 温雅 夏宁 语萱 芷晴 佳妮 媛媛 瑜涵','柏豪 建铭 晓东 亦杰 恺文 立诚 德仁 嘉诚'],
  ['VCT','圣文森特和格林纳丁斯',8,'金斯敦潮汐','Lewis Rose King Young James Grant Smith Davis','Imani Chloe Aya Stella Eva Lyra Naomi Maya','Jaden Noah Patrick Eli Max Keith Adam Shawn'],
  ['FRA','法国',4,'巴黎天际','Leroy Simon Morel Bernard','Camille Inès Manon Lucie','Hugo Jules Adrien Gabriel'],
  ['INA','印度尼西亚',4,'雅加达晨星','Wijaya Santoso Hartono Utami','Ratih Ayu Sari Anita','Bayu Adi Bima Bagus'],
  ['JPN','日本',4,'大阪飞羽','松本 田中 西村 上野','夏美 美月 美香 阳菜','直树 健太 拓真 悠斗'],
  ['KOR','韩国',4,'首尔劲风','金 李 朴 韩','秀雅 智秀 瑞妍 智恩','俊浩 民俊 志勋 宇镇'],
  ['DEN','丹麦',4,'北海霜羽','Holm Juhl Hansen Jensen','Ida Freja Anna Alma','Lukas Asger Emil Mads'],
  ['IND','印度',4,'孟买季风','Rao Patel Sharma Singh','Aditi Neha Tara Sita','Aman Kabir Ravi Dev'],
  ['USA','美国',2,'西雅图林海','Mills Knight Evans Perry','Lily Sophie Mia Elise','Jack Mason James Luke'],
  ['AUS','澳大利亚',2,'悉尼蓝湾','Jones Reed Price Ryan','Ruby Ella Laura Iris','Miles Finn Reid Aaron'],
];
export const archiveTables=[
  [1,'future-series','未来系列赛',16],[8,'international-series','国际系列赛',16],
  [16,'super-300','超级 300',8],[23,'international-challenge','国际挑战赛',16],
  [30,'super-100','超级 100',8],[39,'world-championships','世界锦标赛',8],[46,'world-tour-finals','巡回赛总决赛',8],
];
export const livingScope=key=>typeof key==='string'&&key.startsWith('revival02:');
export function federationName(code,sex,ordinal){
  const [, , , ,family,women,men]=federations.find(row=>row[0]===code);
  const roots=family.split(' '),given=(sex==='male'?men:women).split(' ');
  const surname=roots[ordinal%roots.length];
  const name=given[(ordinal+Math.floor(ordinal/roots.length))%given.length];
  return /[A-Za-z]/.test(name)?name+' '+surname:surname+name;
}
