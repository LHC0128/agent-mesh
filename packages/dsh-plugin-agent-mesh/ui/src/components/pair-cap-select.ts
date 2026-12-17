/**
 * Runtime control for the per-pair hop cap of a running swarm. Pure render: the workbench owns the
 * `/loop-policy` call. `null` restores the default; PAIR_CAP_UNLIMITED turns the cap off.
 */
import type { SwarmRecord } from '../contracts.js';
import { tr } from '../i18n/index.js';
import { h } from '../runtime.js';
import { PAIR_CAP_DEFAULT, PAIR_CAP_UNLIMITED, PAIR_CAP_WINDOW_HOURS } from '../swarm-shared.js';

const DEFAULT_VALUE = 'default';
const PRESETS: readonly number[] = [40, 80, 160];

export interface PairCapSelectProps {
  swarm: SwarmRecord;
  disabled: boolean;
  onChange: (pairHardCap: number | null) => void;
}

function optionLabel(cap: number): string {
  return cap === PAIR_CAP_UNLIMITED ? tr('swarm.pairCapUnlimited') : tr('swarm.pairCapValue', { cap });
}

export function PairCapSelect(props: PairCapSelectProps) {
  const current = props.swarm.loopPolicy?.pairHardCap;
  const value = typeof current === 'number' ? String(current) : DEFAULT_VALUE;
  // A cap set through the API outside the presets must still show as the selected option.
  const custom =
    typeof current === 'number' && current !== PAIR_CAP_UNLIMITED && !PRESETS.includes(current)
      ? [current]
      : [];
  return h(
    'select',
    {
      className: 'am-select',
      'data-role': 'pair-cap',
      value,
      disabled: props.disabled,
      title: tr('swarm.pairCapTitle', { hours: PAIR_CAP_WINDOW_HOURS }),
      onChange: (event: { target: { value: string } }) => {
        const next = event.target.value;
        if (next === value) return;
        props.onChange(next === DEFAULT_VALUE ? null : Number(next));
      },
    },
    h('option', { value: DEFAULT_VALUE }, tr('swarm.pairCapDefault', { cap: PAIR_CAP_DEFAULT })),
    ...[...custom, ...PRESETS, PAIR_CAP_UNLIMITED].map((cap) =>
      h('option', { key: cap, value: String(cap) }, optionLabel(cap)),
    ),
  );
}
