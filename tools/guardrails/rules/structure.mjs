/** Guardrail rules: structure/*. Each rule carries { id, title, why, fix, check }. */
import { violation } from '../lib.mjs';
import { FILE_SIZE_LIMITS } from '../config.mjs';

function lineCount(text) {
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

function limitKind(file) {
  return file.kind === 'test' ? 'test' : 'code';
}

/** Every file the size ratchet governs: package src, panel src, tests and repo tooling. */
function sizedFiles(ctx) {
  return []
    .concat(ctx.srcFiles || [], ctx.uiSrcFiles || [], ctx.testFiles || [], ctx.toolFiles || [])
    .filter(function (file) {
      return !/\.d\.ts$/.test(file.rel);
    });
}

export default [
  {
    id: 'structure/file-size-ratchet',
    title: '文件行数棘轮：新文件不超过默认上限，存量大文件只许变短',
    why:
      '固定上限会变成目标：文件被堆到上限再按体积机械切开（store.ts / store-members.ts），评审与 AI 只能局部推理，' +
      'AI 还会照着最近的长文件继续追加。棘轮让每个存量大文件的当前行数成为它的永久上限。',
    fix:
      '按职责拆分（先原样搬家、保持行为不变，再收敛接口；纯函数/类型/prompt 构造优先拆出），让文件回到上限以内。' +
      '文件变短后运行 node tools/guardrails/run.mjs --tighten 把 size-ratchet.json 里的数值降到实际行数。' +
      '不得抬高 size-ratchet.json 中的任何数值或为新文件加条目（CI 会拒绝抬高）。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      const ratchet = ctx.sizeRatchet || {};
      const seen = new Set();
      for (const file of sizedFiles(ctx)) {
        seen.add(file.rel);
        const lines = lineCount(file.text);
        const kind = limitKind(file);
        const defaultLimit = FILE_SIZE_LIMITS[kind];
        const recorded = Object.prototype.hasOwnProperty.call(ratchet, file.rel) ? ratchet[file.rel] : undefined;
        const limit = recorded === undefined ? defaultLimit : recorded;
        if (lines > limit) {
          out.push(
            violation(file, ruleId, null, {
              snippet: file.rel + ' has ' + lines + ' lines (limit ' + limit + (recorded === undefined ? ', default ' + kind : ', ratchet') + ')',
              detail: recorded === undefined ? 'file exceeds the default size limit' : 'ratcheted file grew',
            }),
          );
        } else if (recorded !== undefined && (lines < recorded || lines <= defaultLimit)) {
          out.push(
            violation(file, ruleId, null, {
              snippet: file.rel + ' ratchet ' + recorded + ' is stale (now ' + lines + ' lines)',
              detail: 'the file shrank; lock in the gain',
              fix: 'Run node tools/guardrails/run.mjs --tighten (it only ever lowers or deletes entries).',
            }),
          );
        }
      }
      for (const rel of Object.keys(ratchet)) {
        if (seen.has(rel)) continue;
        out.push(
          violation({ rel, sf: null, text: '' }, ruleId, null, {
            snippet: rel + ' is in size-ratchet.json but no longer exists',
            detail: 'stale ratchet entry',
            fix: 'Run node tools/guardrails/run.mjs --tighten to drop it.',
          }),
        );
      }
      return out;
    },
  },
];

/** Lowered ratchet for `--tighten`: never raises a value, drops entries at/below the default. */
export function tightenedRatchet(ctx) {
  const ratchet = ctx.sizeRatchet || {};
  const byRel = new Map(
    sizedFiles(ctx).map(function (file) {
      return [file.rel, file];
    }),
  );
  const next = {};
  for (const rel of Object.keys(ratchet).sort()) {
    const file = byRel.get(rel);
    if (!file) continue;
    const lines = lineCount(file.text);
    if (lines <= FILE_SIZE_LIMITS[limitKind(file)]) continue;
    next[rel] = Math.min(ratchet[rel], lines);
  }
  return next;
}
