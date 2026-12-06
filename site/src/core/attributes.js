import { ageWeeksAt, WEEKS_PER_SEASON } from './time.js';

const attribute = (name, group, meaning, observable, when, training, boundary) =>
  Object.freeze({ name, group, meaning, observable, when, training, boundary });

// Match signals and drills describe the intended mechanics. They do not prescribe coefficients.
export const ATTRIBUTE_DICTIONARY = Object.freeze({
  smash: attribute('杀球', 'technical', '以向下发力形成进攻威胁的击球技术',
    '可用高点击球时形成更有穿透力的下压球', '有合适击球高度、身体平衡与挥拍空间',
    '后场定点下压及不同来球的杀球衔接', '技术质量与爆发起动、身体高度及摆脱路线分别建模'),
  netPlay: attribute('网前', 'technical', '近网空间的触球手感与技术',
    '搓放贴网、挑球过身、扑球窗口处理', '来球进入近网触球范围且球员可到达',
    '前场多球搓放、推挑及触球点控制', '负责网前动作特有的约束，落点控制仍按控球的职责处理'),
  control: attribute('控球', 'technical', '对目标落点、深度、线位与力度的执行精度',
    '目标落点的常态偏差及边线附近的误差', '已选择合法且身体可执行的球路',
    '定线、定深、定速目标练习', '决定典型瞄准精度；稳定性负责偶发的执行波动，同一误差来源只计一次'),
  defense: attribute('防守', 'technical', '受压时化解下压、追身及被动低球的处理技术',
    '受攻来球下的有效挡、挑与过渡', '存在明显时间或身体压力的对方进攻来球',
    '接杀挡网、低点救球及受压转守为攻', '负责防守触球选择与质量，不代替步法到位或接发技术'),
  drive: attribute('平抽挡', 'technical', '中前场高速平行来球的短挥拍抽挡技术',
    '连续平击中抢点、主动推进和维持线路', '低弧度快速来球和近身短挥拍窗口',
    '中场双侧连续平抽、攻防转换和挡抽互换', '擅长平球交换；被明显压制的防守触球单列'),
  deception: attribute('假动作', 'technical', '通过同一准备动作隐藏或改变出球意图的技术',
    '让对方提前重心转移或延后有效反应', '有伪装窗口且击球姿态允许',
    '相似拍面准备的多落点、延迟出手练习', '影响对手判断线索，不另加我方跑速或普遍控球精度'),
  explosiveness: attribute('爆发力', 'physical', '短时启动、蹬伸和快速产生力量的能力',
    '从静止起动或短距离突发动作更快达到所需速度', '身体允许瞬间加速或蹬伸',
    '短距启动、蹬伸和变化方向的专项体能', '提供瞬时动力；步法负责出步选择、路线及回位效率'),
  footwork: attribute('步法', 'physical', '在场地上选择并执行高效移动、制动与回位的能力',
    '更少失位、合理垫步、来球后更快恢复准备姿态', '连续移动、转身或需建立击球姿态',
    '多方向步法、制动与回位串联', '描述移动组织与效率，瞬时最大加速度归爆发力'),
  stamina: attribute('耐力', 'physical', '维持身体输出以及承受连续负荷的基础能力',
    '相同负荷下长回合与多局的输出衰减不同', '实际负荷逐步累积',
    '持续间歇、长回合和运动恢复安排', '是长期能力；当前体能、短时疲劳和伤病是状态'),
  shotAwareness: attribute('球路意识', 'judgment', '理解当前站位、来球线索及可用空档的能力',
    '在已有线索下选择合理球路与覆盖区域', '需要判断当前回合的可用动作或预判方向',
    '视频停帧判断、空档识别与多情境决策', '读取当下线索；对手套路改变后修正策略的速度归应变'),
  adaptability: attribute('应变能力', 'judgment', '发现既有打法失效后更新决策的能力',
    '随对手变奏或条件变化调整落点、节奏或站位取舍', '新信息与已采用的策略不再相符',
    '变规则对练、局间复盘及对手变化后的调整', '影响跨回合调整，不为同一次看见空档重复加成'),
  consistency: attribute('稳定性', 'judgment', '维持平常动作质量并降低偶发失误的能力',
    '相同条件反复执行时少见异常失误或断档', '多次相近击球，每次仍受身体和局势约束',
    '同质量多球、重复击球及注意力耐受', '影响偶发波动；平均落点精度归控球，关键分额外压力归抗压'),
  composure: attribute('抗压能力', 'judgment', '在关键比分或紧张局势下维持常态表现的能力',
    '关键分判断及执行较少偏离自己的平常基准', '规则明确标记的可解释压力情境',
    '局末、落后及赛点的情境化对练', '只处理压力作用，不设固定逆转或无条件大赛加成'),
  serve: attribute('发球', 'technical', '合法发球并控制发球质量和线路的能力',
    '发球高度与落点质量、给第三拍创造条件', '由该球员执行合法开球动作',
    '短发、长发及变化线路和节奏', '只负责发球一方的开球技术，接发者使用接发球'),
  returnServe: attribute('接发球', 'technical', '识别发球并完成第一拍回应的能力',
    '识别偷后场与短发、以首拍建立中性或进攻态势', '面对合法发球后的第一拍',
    '短长发球随机识别及接发抢点', '只负责接发方第一拍，不在普通接球中叠加'),
});
export const ATTRIBUTE_KEYS = Object.freeze(Object.keys(ATTRIBUTE_DICTIONARY));

export const RATING_SCALE = Object.freeze({ id: 'rating-0-100-milli-v1', min: 0, max: 100, ticksPerPoint: 1000 });
export const STARTER_PARAMETERS = Object.freeze({
  id: 'm21-trial-b-v1', scaleId: RATING_SCALE.id, trial: true, age: 16, min: 30, max: 65, budget: 735,
  talent: Object.freeze({ technicalHeadroom: 90, learningEfficiency: 70, physicalPotential: 85, longevity: 75 }),
});

export function isCareerRating(value) {
  return Number.isFinite(value) && value >= RATING_SCALE.min && value <= RATING_SCALE.max &&
    Math.round(value * RATING_SCALE.ticksPerPoint) / RATING_SCALE.ticksPerPoint === value;
}

export function ratingToTicks(value) {
  if (!isCareerRating(value)) throw new RangeError('invalid career rating');
  return Math.round(value * RATING_SCALE.ticksPerPoint);
}

export function ratingFromTicks(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > RATING_SCALE.max * RATING_SCALE.ticksPerPoint) {
    throw new RangeError('invalid rating ticks');
  }
  return value / RATING_SCALE.ticksPerPoint;
}

export const displayRating = value => Math.round(ratingToTicks(value) / RATING_SCALE.ticksPerPoint);

function hasRatings(ratings, predicate) {
  return ratings !== null && typeof ratings === 'object' && !Array.isArray(ratings) &&
    Object.keys(ratings).length === ATTRIBUTE_KEYS.length && ATTRIBUTE_KEYS.every(key =>
      Object.hasOwn(ratings, key) && predicate(ratings[key]));
}

export function summarizeRatings(ratings) {
  if (!isRatingVector(ratings)) return undefined;
  const total = ATTRIBUTE_KEYS.reduce((sum, key) => sum + ratingToTicks(ratings[key]), 0);
  return Math.round(total / (ATTRIBUTE_KEYS.length * RATING_SCALE.ticksPerPoint));
}

export const isRatingVector = ratings => hasRatings(ratings, isCareerRating);

export function starterAllocation(ratings) {
  const { min, max, budget } = STARTER_PARAMETERS;
  if (!hasRatings(ratings, value => Number.isSafeInteger(value) && value >= min && value <= max)) {
    throw new RangeError('invalid starter ratings');
  }
  const copy = Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, ratings[key]]));
  const allocated = Object.values(copy).reduce((sum, value) => sum + value, 0);
  const unallocated = budget - allocated;
  if (unallocated < 0) throw new RangeError('starter budget exceeded');
  return { ratings: copy, allocated, unallocated, budget, status: unallocated === 0 ? 'complete' : 'draft' };
}

export function resetStarterAllocation() {
  return starterAllocation(Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, STARTER_PARAMETERS.min])));
}

export function ageYears(bornAtWeek, absoluteWeek) {
  return Math.floor(ageWeeksAt(bornAtWeek, absoluteWeek) / WEEKS_PER_SEASON);
}
