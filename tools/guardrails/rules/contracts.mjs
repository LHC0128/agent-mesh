/** Guardrail rules: contracts/*. Each rule carries { id, title, why, fix, check }. */
import ts from 'typescript';
import { violation, forEachNode } from '../lib.mjs';
import { SUMMARY_CONTRACTS } from '../config.mjs';

export default [
  {
    id: 'contracts/no-lossy-cast',
    title: '禁止把剥掉字段的对象 cast 回完整契约类型（改用 *Summary 摘要类型）',
    why:
      '快照和生命周期事件为了省流量会剥掉大字段（binding messages、session recentEvents）。把剥完的对象 ' +
      '`as` 回完整类型后类型检查照样通过，消费者以为字段存在、运行时拿到 undefined，测试也不会红：' +
      '聊天记录就是这样在窗口重开后整段消失的——服务端把摘要 cast 成完整 record，客户端再读 messages。',
    fix:
      '改用配套摘要类型（SUMMARY_CONTRACTS：SessionBindingRecord -> SessionBindingSummary）或直接返回真实形状；' +
      '需要全量字段时调用返回全量的接口（GET /agent-mesh/api/bindings），不要 as 回完整类型。',
    check(ctx) {
      const ruleId = this.id;
      const out = [];
      // uiSrcFiles is a subset of uiFiles; scanning both would report one node twice.
      const files = (ctx.srcFiles || []).concat(ctx.uiSrcFiles || []);
      for (const file of files) {
        if (!file.sf) continue;
        forEachNode(file.sf, function (node) {
          if (!ts.isAsExpression(node) && !ts.isTypeAssertionExpression(node)) return;
          const typeText = node.type.getText(file.sf).replace(/\s+/g, '');
          const summary = SUMMARY_CONTRACTS[typeText];
          if (!summary) return;
          out.push(
            violation(file, ruleId, node, {
              snippet: node.getText(file.sf),
              detail: 'cast to the full contract ' + typeText + ' although its summary variant exists',
              fix:
                'Use ' + summary + ' here, or call the endpoint that really returns ' + typeText + '.' +
                ' Casting a stripped object back to the full type compiles but lies at runtime.',
            }),
          );
        });
      }
      return out;
    },
  },
];
