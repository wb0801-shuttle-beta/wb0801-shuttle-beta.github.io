import { openOlympusTrial } from './olympus-trial.js';
import { openIncrementalStore } from '../checkpoint/incremental-store.js';
import { BACKUP_MAX_BYTES, encodeCareerBackup, restoreCareerBackup } from '../checkpoint/portable-backup.js';
import { parseStrictJSON } from '../checkpoint/encoding.js';
import { DATABASE, FULL_GAME_PROFILE, RUNTIME, WRITER_EDITION, createPlayProfile } from './profile.js';
import { M7_PROFILE } from './club-program.js';
import { RECRUITMENT_PROFILE } from './recruitment.js';
import { OPERATIONS_PROFILE } from './operations.js';
import { recoverLatest } from './latest-recovery.js';
import { makeOperation, proposeOperation } from './play.js';
import { planWeekBatch } from './week-batch.js';
import { managementEnded } from './management.js';

const ACTIVE = 'sd:m54:active-slot';
const descriptorKey = slot => 'sd:m54:profile:' + slot;
const confirmedKey = slot => 'sd:m54:known-slot:' + slot;
const outboxPrefix = slot => 'sd:m54:pending:' + slot + ':';
const reviewKey = slot => 'sd:m54:review:' + slot;
export const slotName = () => 'trial-' + crypto.randomUUID().replaceAll('-', '');

export function activeTrial(storage = localStorage) {
  const slot = storage.getItem(ACTIVE);
  return slot ? trialReference(slot,storage) : null;
}

export function trialReference(slot,storage = localStorage) {
  return { slot, descriptor: parseStrictJSON(storage.getItem(descriptorKey(slot)), { maxBytes: 8192 }) };
}

export function knownTrials(storage = localStorage) {
  const prefix = confirmedKey('');
  return Object.keys(storage).filter(key => key.startsWith(prefix)).map(key => {
    const slot = key.slice(prefix.length);
    return { slot,name:storage.getItem(key) };
  });
}

export const PROBLEMS = Object.freeze({
  'legacy-no-active-contract': '仅能安排俱乐部现役签约球员退役。',
  'legacy-court-or-week-locked': '该球员本周的训练或赛事仍待结束。',
  'legacy-under-age': '下一代年满 16 岁后可入队。',
  'legacy-predecessor-active': '当前传承球员仍在役。',
  'legacy-signing-cash': '可用资金不足以支付传承球员的签约费及首周薪资。',
  'club-guidance-missing': '请先完成页面列出的经营教学任务。',
  'club-operating-shortfall': '本周已确认资金不足以支付必要费用。此进度仍可备份，当前没有执行危机救助。',
  'club-travel-insufficient': '扣除已有预留后，余额不足以承担本次出行。',
  'club-roster-week-locked': '这名球员本周已锁定报名，暂不能调整相关阵容。',
  'club-roster-capacity': '当前项目没有可用名额。',
  'club-roster-category': '选择的球员或组合不符合项目资格。',
  'club-roster-unchanged': '选中的阵容已经确认。',
  'club-enable-next-week': '请在尚未安排训练和报名的新周启用经营。',
  'club-guidance-roster-empty': '请先安排至少一项比赛阵容。',
  'club-management-existing': '俱乐部经营已启用。',
  'club-management-required': '请先在俱乐部页面启用经营。',
  'club-management-guided': '请先完成经营教学。',
  'club-career-ended': '俱乐部生涯已结束，仍可查看历史和导出备份。',
  'club-contract-not-active': '这份合约已到期，或球员不属于当前俱乐部。',
  'club-contract-renewal-window': '最后一个赛季才能续约，每份有效合约可预先续约一次。',
  'club-contract-week-locked': '请先完成已开始的训练或退出相关赛事，再处理解约。',
  'club-contract-lineage': '传承球员可在生涯档案中安排退役。',
  'club-retired-coach-unavailable': '这名退役球员暂不可聘为教练。',
  'club-cash-reserve': '可用资金不足。请保留参赛预留及下一周必要费用。',
  'club-coach-occupied': '该教练岗位已有人员。',
  'club-coach-empty': '该岗位暂无教练。',
  'club-facility-max': '该设施已达到最高等级。',
  'club-endorsement-unavailable': '当前成绩、合约名额或品牌类别不符合此次合作条件。',
  'club-product-unavailable': '该授权条件尚未满足，或授权仍有效。',
  'r-activation-required': '请先启用招募。',
  'r-legacy-guidance-age': '历史好友已超过完整的 18 岁待签窗口，可继续及备份原版进度。',
  'r-activation-unavailable': '此生涯已启用招募，或尚未满足启用条件。',
  'r-batch-open': '请先处理当前批次，并按「全部保留」。',
  'r-no-result-batch': '当前批次已确认，请读取最新进度。',
  'r-no-pending-candidate': '这些候选已处理或已过期。',
  'r-insufficient-tickets': '招募券不足，余额没有变化。',
  'r-guarantee-used': '首次十连保障已经使用。',
  'r-guided-draw-required': '请先完成序章中的好友十连。',
  'r-finish-guidance-first': '请先完成当前候选教学。',
  'r-close-results-before-signing': '请先在本批结果按「全部保留」，再进入签约。',
  'm7-candidate-unavailable': '该候选已签约、已到期，或当前训练周已开始。',
  'm7-invalid-signing': '资金或球员资格不足，合同没有成立。',
  'm7-invalid-assignment': '所选项目已满，或与候选资格不符。',
  'm7-prologue-required': '请先确认当前开局步骤。',
  'm7-permit-unavailable': '当前没有可用建队许可。',
  'm7-operation-failed': '本次业务未确认，请保留当前存档。',
  'stale-parent': '另一页面已提交。赛果已重新读取，请按最新赛程操作。',
  'transaction-conflict': '原操作编号已被其它内容占用。请保留备份交给审核人员。',
  'logical-conflict': '这项业务已有确认凭证，当前请求未再次入账。',
  'retired-effect-needs-review': '旧分支曾确认过这笔赛事结算。此生涯停在核查点。请保留原档，可导出备份、返回首页，或使用安全的完整备份继续。',
  'retired-intent': '此操作属于已废弃分支，未应用到当前生涯。',
  'writer-updated': '试玩已更新。请关闭旧页面并刷新。',
  'read-only': '当前运行环境无法精确续写。可导出备份，并在原环境继续。',
  'pending': '保存结果待核对。请选择「核对原操作」，当前不会创建新操作。',
  'restore-pending': '该生涯还有操作待核对，未导入备份。请打开原生涯并选择「核对原操作」，再尝试恢复。',
  'world-events-pending': '本周仍有羽坛赛事待处理，请选择「完成本周并推进」。',
  'world-field-not-open': '请先发布本周榜单，再处理当前赛事的报名。',
  'world-field-unavailable': '本项目已有确认的参赛名单，请重新读取赛事。',
  'world-player-ineligible': '目前没有符合该项目报名资格的我方球员。',
  'athlete-already-playing': '先完成另一场正在进行的比赛。',
  'unfinished-draw': '先完成本周签表里的比赛。',
  'unfinished-team-edition': '先完成本周团体赛事。',
  'unpublished-project': '本周仍有锁定项目等待发布签表或正式关闭。',
  'training-plan-unavailable': '本周计划已开始，或当前伤病需要降低训练强度。',
  'ranked-selection-order': '请按截止排名规定的顺序录取。',
  'ranking-cutoff-not-published': '报名截止榜单还没有发布。',
  'confirmation-required': '请先确认球员当前伤病状态。',
  'blocked': '医疗限制阻止参赛，请核对本场球员的健康状态。',
  'same-project-duplicate': '这名球员在本项目已有报名。',
});

export function messageFor(value) {
  const code = value?.code ?? value?.status;
  if (PROBLEMS[code]) return PROBLEMS[code];
  if (value?.name === 'QuotaExceededError') return '存储空间不足。上一次保存仍有效。可先导出备份，再核对原操作。';
  if (/limit|exceeds|budget|capacity/i.test(value?.message)) return '档案或操作超过试玩容量。上一次保存仍有效，请先导出备份。';
  if (/latest-only/i.test(value?.message)) return '这份备份无法与当前确认进度安全衔接。请保留原档和备份，返回原环境继续。';
  if (['incompatible archive writer runtime','incompatible history checkpoint plan'].includes(value?.message))
    return '版本尚未完整更新，原进度仍有效。请关闭旧页面、刷新，再核对原操作。';
  if (/runtime|unconfirmed tournament|exact replay|source .*differs/i.test(value?.message)) return '这份备份无法在当前环境精确恢复。请保留文件，并用原环境打开。';
  return value?.message ?? (code ? '操作未能确认（' + code + '）。' : '操作未能完成。');
}

export async function openTrial(descriptor, { slot, create = false, backup, storage = localStorage,
  writerEpoch = WRITER_EDITION, diagnostics = false, database = DATABASE, lightweight = false, recovery } = {}) {
  if (lightweight) {
    // PG5 admission is deliberately isolated: no active profile, outbox,
    // writer epoch or stored career in the player's old database is touched.
    const legacy=backup?.startsWith('{"version":"shuttle-career-replay-v1"') ? async()=>{
      const temporary={getItem(k){return this[k]??null;},setItem(k,v){this[k]=v;},removeItem(k){delete this[k];}};
      const name='shuttle-dynasty-pg4-isolated-migrate-'+crypto.randomUUID();
      try {
        const trial=await openTrial(descriptor,{backup,storage:temporary,database:name,writerEpoch});
        return {state:trial.state,pending:trial.pending,blocked:trial.blocked,download:trial.download,
          close(){trial.close();indexedDB.deleteDatabase(name);}};
      }catch(error){indexedDB.deleteDatabase(name);throw error;}
    }:undefined;
    return openOlympusTrial(descriptor,{create,backup,legacy,storage,database,writerEpoch,slot,recovery});
  }
  const latest=[M7_PROFILE,RECRUITMENT_PROFILE,OPERATIONS_PROFILE,FULL_GAME_PROFILE].includes(descriptor?.format);
  if (create && !latest) throw new RangeError('历史开局只可读取或恢复');
  const profile = createPlayProfile(descriptor);
  if (latest) slot='m7-'+descriptor.tokens.careerToken;
  const store = await openIncrementalStore({ name: database, source: profile.source, runtimeId: RUNTIME,
    archival: true, writerEpoch, diagnostics });
  let session, state, inFlight = false, blocked = null;
  const take = confirmed => { session = confirmed; state = store.fetchState(session); };
  const open = () => /^recovery-/.test(slot) ? store.openRestored(slot) : store.open(slot);
  const reload = async () => { const found = await open(); if (!found) throw new Error('没有已确认的试玩生涯'); take(found.session); };
  try {
    if (backup !== undefined) {
      if (latest) {
        // Only this same career is guarded. Do not clear or replay its
        // pending intents while replacing or fast-forwarding confirmed data.
        if (Object.keys(storage).some(key=>key.startsWith(outboxPrefix(slot)))) {
          const code='restore-pending';
          throw Object.assign(new Error(PROBLEMS[code]),{code});
        }
        take(await recoverLatest(store,slot,profile.source,RUNTIME,backup));
      }
      else {
        const restored = await restoreCareerBackup(store, backup);
        slot = restored.slot;
        take(restored.session);
      }
      storage.setItem(descriptorKey(slot), JSON.stringify(descriptor));
    } else if (create) {
      storage.setItem(descriptorKey(slot), JSON.stringify(descriptor));
      const saved = await store.admit(slot, JSON.stringify(profile.source.genesis), { origin: 'local-full' });
      if (saved.status !== 'committed') throw Object.assign(new Error(messageFor(saved)), { code: saved.status });
      take(saved.session);
    } else await reload();
    if (storage.getItem(reviewKey(slot)) === 'retired-effect-needs-review') blocked = 'retired-effect-needs-review';
    storage.setItem(confirmedKey(slot), descriptor.profile.name);
    storage.setItem(ACTIVE, slot);
  } catch (error) { store.close(); throw error; }

  const outboxKey = request => outboxPrefix(slot) + request.body.rows[0].transactionId;
  const pending = () => Object.keys(storage).filter(key => key.startsWith(outboxPrefix(slot)))
    .map(key => parseStrictJSON(storage.getItem(key)));

  function handleRejection(result) {
    if (['writer-updated', 'retired-effect-needs-review', 'transaction-conflict'].includes(result.status)) blocked = result.status;
    if (blocked === 'retired-effect-needs-review') storage.setItem(reviewKey(slot),blocked);
  }

  // Retirement is irreversible. Another tab can have sealed the club since
  // this tab last rendered. Never rebase a decision onto a different head.
  async function checkRetirement(parent) {
    await reload();
    if (managementEnded(state)) return {status:'rejected',code:'club-career-ended'};
    if (parent!==undefined && session.id!==parent) return {status:'stale-parent'};
    if (session.readOnly) return {status:'read-only'};
    return null;
  }

  async function reconcile(request, { send, fault, retry = false } = {}) {
    const id = request.body.rows[0].transactionId;
    const prior = await store.query(slot, id);
    let result;
    if (prior) result = { status: prior.confirmation.requestId === request.id ? 'already-confirmed' : 'transaction-conflict',
      applicability: prior.applicability, confirmation: prior.confirmation };
    else if (send) {
      // A prior confirmation above always wins. Retain an unsent intent on
      // a sealed head; on an active head the store still checks the original
      // signed parent and resolves any stale request as an explicit conflict.
      if (retry && request.body.rows[0].command.type==='legacy-retire') {
        const stop=await checkRetirement();
        if (stop) return stop;
      }
      result = await store.submit(request, fault);
    }
    else return { status: 'pending' };
    if (result.status === 'committed') take(result.session);
    else if (result.status === 'already-confirmed' && result.applicability === 'retired') result = { ...result, status: 'retired-intent' };
    if (['already-confirmed','stale-parent','conflict','logical-conflict','retired-intent','writer-updated'].includes(result.status)) await reload();
    handleRejection(result);
    storage.removeItem(outboxKey(request));
    return result;
  }

  async function exclusive(action) {
    if (inFlight) return { status: 'pending' };
    inFlight = true;
    try { return await action(); } finally { inFlight = false; }
  }

  function commit(command, { capture = false, fault, worldLimit = 1 } = {}) {
    return exclusive(async () => {
      if (blocked || session.readOnly || !command) return { status: blocked ?? (session.readOnly ? 'read-only' : 'no-action') };
      if (pending().length) return { status: 'pending' };
      if (command.type==='legacy-retire') {
        const stop=await checkRetirement(session.id);
        if (stop) return stop;
        if (pending().length) return {status:'pending'};
      }
      const group = latest && !capture && worldLimit>1 && command.type!=='advance-week';
      const preview=!group&&!capture&&(command.type==='team-training'||command.type==='training-plan')
        ? await store.trainingPreview(session,command):undefined;
      const operation = preview ?? (group ? planWeekBatch(state,profile.source.context,command,worldLimit) :
        capture ? makeOperation(state, profile.source.context, command, { capture }) :
        proposeOperation(state, profile.source.context, command));
      if (operation.status !== (capture ? 'accepted' : 'candidate')) return operation;
      const rows=group ? operation.rows : [operation.row];
      let request=await store.issue(session,rows);
      try { storage.setItem(outboxKey(request),JSON.stringify(request)); }
      catch(error) {
        if(rows.length===1 || error?.name!=='QuotaExceededError')throw error;
        // setItem failure is atomic and no request has been submitted.
        // Retain the original command's transaction id and retry it alone.
        request=await store.issue(session,[rows[0]]);
        storage.setItem(outboxKey(request),JSON.stringify(request));
      }
      try {
        const result = await reconcile(request, { send: true, fault });
        return { ...result, clip: ['committed','already-confirmed'].includes(result.status) &&
          result.confirmation.head === session.id ? operation.clip : null };
      } catch (error) {
        const recovered = await reconcile(request);
        if (recovered.status !== 'pending') return recovered;
        error.pending = true;
        throw error;
      }
    });
  }

  return Object.freeze({ profile, slot, descriptor, get state() { return state; }, get session() { return session; },
    get blocked() { return blocked ?? (session.readOnly ? 'read-only' : null); }, pending,
    commit, reload, close: store.close,
    retry() {
      return exclusive(async () => {
        const results = [];
        for (const request of pending()) results.push(await reconcile(request, { send: !blocked, retry:true }));
        return results.at(-1) ?? { status: 'no-action' };
      });
    },
    async download() {
      const body = await encodeCareerBackup(await store.backupHistory(slot));
      return JSON.stringify(descriptor) + '\n' + body;
    },
    ...(diagnostics ? { store } : {}),
  });
}

export async function restoreTrial(text, options = {}) {
  if (typeof text !== 'string' || text.length > BACKUP_MAX_BYTES + 8192) throw new RangeError('backup exceeds intake budget');
  const end = text.indexOf('\n');
  if (end < 1 || end > 8192) throw new TypeError('无法识别试玩备份的来源');
  const descriptor = parseStrictJSON(text.slice(0, end), { maxBytes: 8192 });
  return openTrial(descriptor, { ...options, backup: text.slice(end + 1) });
}
