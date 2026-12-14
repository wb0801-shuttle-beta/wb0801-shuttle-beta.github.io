// These competitor lanes are independent of the player's career token. A lane
// keeps its sex, age, physical profile, visual seed, ratings and doubles partner.
// The three association slots are localized (home, visiting Asian club, France).
import { ATTRIBUTE_KEYS } from '../core/attributes.js';
import { createEntityId } from '../core/identity.js';
import { createPhysique } from '../core/physique.js';
import { createRandomCursor, deriveTaskStream, RNG_ALGORITHM } from '../core/random.js';

export const archiveVersion='dawn-circuit-1';
export const archiveSeasons=10;
export const seedFor=index=>({worldSnapshotId:archiveVersion+'-'+index,futureSeed:(0xa7510+index).toString(16).padStart(32,'0')});
const groups=[[29,27,31,26,24,22,20,18],[28,27,23,19],[32,26,22,20]];
const names={
  MYS:[['林欣仪','郑艾妮','庄佩珊','张雅琳','苏祺恩','周静怡','陈佳柔','黄贝恩'],['陈俊杰','郭昊扬','李伊凡','黄凯文','梁振华','卓文浩','吴家明','杨伟翔']],
  CHN:[['刘乔安','赵梁溪','王方晴','徐宁','陈桃','苏予','方可人','张艺君'],['邱何森','王陈堃','程远','周润','林天成','陆光','辛杰','陶春生']],
  SGP:[['李语萱','孙夏宁','赵嘉悦','温晓雯','黄海晴','卢雪霏','方淑仪','吕雅诗'],['罗志恒','吴嘉诚','许浩扬','刘家乐','张振霖','杨伟康','冯汉铭','谢俊豪']],
  VCT:[['Amaya','Chloe','Alicia','Imani','Stella','Grace','Zoe','Maya'],['Jaden','Noah','Isaac','Tyrese','Dylan','Aaron','Liam','Ryan']],
  FRA:[['Camille','Lucie','Inès','Clara'],['Hugo','Louis','Jules','Noé']],
};
export function historicPlayers(index,careerId,associations,offset=0){
  if(!Number.isInteger(index)||index<0||index>7)throw new RangeError('未识别的羽坛剧本');
  const seed=seedFor(index);
  const players=[];
  for(const [g,ages] of groups.entries())for(const [s,sex] of ['female','male'].entries())for(const [lane,age] of ages.entries()){
    const number=players.length, h=sex==='female'?1580:1660;
    const random=createRandomCursor(RNG_ALGORITHM,deriveTaskStream(seed,'world','person:'+number));
    const association=associations[g], bornAtWeek=1+offset-52*age;
    const level=age<=20?random.integer(44,54):age<=24?random.integer(49,61):lane===0?random.integer(71,82):random.integer(52,68);
    players.push({
      id:createEntityId(careerId,'athlete',number+3),name:names[association.code][s][(lane+index)%ages.length],
      sex,hand:random.integer(0,6)?'right':'left',associationId:association.id,status:'active',bornAtWeek,
      appearance:{seed:deriveTaskStream(seed,'world','look:'+number).state,revision:1},
      physique:createPhysique({sex,bornAtWeek,adultTargetHeightMm:random.integer(h,h+240)},offset+1),
      ratings:Object.fromEntries(ATTRIBUTE_KEYS.map(k=>[k,random.integer(level-9,level+9)])),
      talent:{technicalHeadroom:random.integer(60,95),learningEfficiency:random.integer(54,90),
        physicalPotential:random.integer(62,94),longevity:random.integer(55,90)},
    });
  }
  return players;
}
