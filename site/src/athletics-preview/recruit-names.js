import {createRandomCursor,deriveRecruitmentStream,RNG_ALGORITHM} from '../core/random.js';

// Frozen pool-v2 replay data. A future change to these lists, their order or
// collision preferences needs a new explicit policy; never patch an old batch.
export const RECRUIT_NAME_POLICY='pool-v2';
const names=(family,male,female)=>({
  family:family.split(' '),male:male.split(' '),female:female.split(' '),
});
const pools={
  MYS:names('陈 林 李 黄 吴 刘 王 杨 张 钟 蔡 郑 洪 罗 周 许 苏 曾 何 叶 梁 沈 谢 邱',
    '宇杰 俊彦 凯文 奕辰 俊浩 子铭 伟翔 志明 承恩 靖豪 建辉 恩泽 家贤 德宇 廷轩 凯翔 永乐 文韬 明翰 国铭 凯杰 立谦 俊维 瑞麟',
    '佳宁 心怡 欣妍 佩雯 子琪 思恩 依琳 美仪 慧敏 嘉欣 凯莉 家颖 恩仪 芷晴 诗涵 慧娴 晓盈 佩珊 语彤 慧欣 巧恩 以欣 静雯 欣怡'),
  CHN:names('周 宋 苏 韩 李 陆 王 张 陈 赵 胡 孙 沈 高 徐 郭 许 朱 方 马 郑 梁 唐 吴',
    '明远 宇泽 昊阳 子恒 正轩 晨帆 一鸣 文昊 浩然 俊杰 博文 思远 亦航 嘉恒 子墨 远航 宇峰 雨辰 明哲 钧浩 奕帆 智宸 锦程 彦霖',
    '依然 馨月 思颖 雨桐 语柔 可欣 安琪 佳音 沐晴 晓彤 芷兰 一诺 欣然 明悦 诗宁 嘉禾 紫萱 舒雅 佳琪 婧怡 妍希 星遥 静姝 宁馨'),
  SGP:names('陈 王 郑 林 梁 张 李 黄 蔡 吴 许 洪 谢 曾 杨 刘 周 何 罗 邱 沈 姚 郭 邓',
    '俊熙 明哲 杰文 天浩 瑞文 志扬 耀杰 家豪 凯翔 俊贤 文耀 志豪 国伟 智轩 卓文 昱翔 子豪 伟明 俊廷 皓轩 凯铭 仁杰 俊霖 维扬',
    '佩莹 丽萱 婉婷 若琳 雪琪 晓雯 慧仪 嘉敏 欣妤 芷涵 思琪 慧玲 佳颖 定欣 心慧 咏欣 美琪 诗婷 婉莹 佳怡 静宜 欣彤 雅惠 舒婷'),
  VCT:names('James Charles Lewis John Williams Thomas King Joseph Roberts Wilson Adams Edwards Peters Richards Alexander Brown Clarke Francis Samuel Jackson George Henry Mitchell Cato',
    'Noah Jayden Isaac Ethan Aaron Malik Caleb Andre Gabriel Elijah Joel Kieran Marcus Nathan Isaiah Devon David Joshua Akeem Adrian Cameron Jared Micah Liam',
    'Chloe Amaya Layla Maya Naomi Kendra Kayla Tiana Abigail Brianna Kiara Zara Aaliyah Jasmine Danielle Leah Kelsey Alicia Nicole Serena Emma Simone Jade Kayla-Marie'),
};
// Compound given names, kept separate from surname/given-name combinations.
const local={
  male:['Adam Amir Danish Faiz Haris Imran Irfan Muhammad Arif Syafiq Aiman Izzat','Hakim Hakimi Iskandar Azri Afiq Haikal Farhan Zikri Ridzuan Firdaus Haziq Rizal'],
  female:['Nur Siti Aina Amira Alia Farah Hana Alya Zara Iman Nadia Sarah','Sofea Amani Izzati Yasmin Aisyah Nabila Huda Adilah Syahirah Farhana Aqilah Batrisyia'],
};
const compound=Object.fromEntries(Object.entries(local).map(([sex,parts])=>[sex,parts.map(p=>p.split(' '))]));
const key=name=>name.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');

export function createNamePicker(career,pending,protectedName) {
  const {athletes,associations}=career.entities;
  const founder=athletes.find(a=>a.id===career.opening.athleteId);
  const code=associations.find(row=>row.id===founder.associationId).code;
  const list=pools[code];
  const used=new Set(athletes.map(a=>key(a.name)));
  for(const row of pending) used.add(key(row.athlete.name));
  const reserved=new Set(protectedName?[key(protectedName)]:[]);
  return (serial,sex)=>{
    const given=list[sex], family=list.family;
    const ordinary=family.length*given.length;
    const [first,second]=compound[sex];
    const size=ordinary+(['MYS','SGP'].includes(code)?first.length*second.length:0);
    const stream=deriveRecruitmentStream(career.settlement.seedContext,RECRUIT_NAME_POLICY+':'+serial);
    const start=createRandomCursor(RNG_ALGORITHM,stream).integer(0,size-1);
    // One finite walk from an independent serial: never re-roll the player,
    // rarity or portrait. Prefer avoiding *all* known players; even with an
    // exhausted historical pool, protect this batch and the scripted friend.
    let choice;
    for(let offset=0;offset<size;offset++){
      const i=(start+offset)%size;
      const name=i>=ordinary
        ? first[Math.floor((i-ordinary)/second.length)]+' '+second[(i-ordinary)%second.length]
        : code==='VCT' ? given[i%given.length]+' '+family[Math.floor(i/given.length)]
        : family[Math.floor(i/given.length)]+given[i%given.length];
      const id=key(name);
      if(reserved.has(id))continue;
      choice??=name;
      if(!used.has(id)){choice=name;break;}
    }
    reserved.add(key(choice));
    return choice;
  };
}
