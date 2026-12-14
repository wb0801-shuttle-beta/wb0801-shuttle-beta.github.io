import { managementEnded } from '../../src/athletics-preview/management.js';

// Browser command boundary only. Previously confirmed archives are still
// reproduced by the existing replay engine, including legacy receipts.
export function requireWritableCareer(state) {
  if (managementEnded(state)) {
    throw Object.assign(new Error('俱乐部生涯已结束，仍可查看历史和导出备份。'),
      {code:'club-career-ended'});
  }
}
