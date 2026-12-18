import {
  AgentInstallError,
  invalidateAdapterCache,
  planAgentInstall,
  runAgentInstall,
  type AgentInstallPlan,
  type AgentInstallResult,
} from '@agent-mesh/adapters';
import { errorMessage } from '@agent-mesh/wire';
import { ConflictError, NotFoundError, ValidationError } from './mesh-errors.js';

/** What the settings page shows while and after a one-click agent install runs. */
export interface AdapterInstallJobView {
  adapterId: string;
  state: 'running' | 'succeeded' | 'failed';
  command: string;
  startedAt: string;
  finishedAt?: string;
  exitCode?: number | null;
  timedOut?: boolean;
  /** Tail of npm's output, so a permission or network failure is readable in the panel. */
  output: string;
}

const MAX_OUTPUT_CHARS = 16 * 1024;

type Planner = (adapterId: string) => AgentInstallPlan;
type Runner = (plan: AgentInstallPlan, options: { onOutput?: (text: string) => void }) => Promise<AgentInstallResult>;

/**
 * One-click agent installs. Only one runs at a time: two `npm install --global` runs race on the
 * same global prefix. A finished job keeps its record (for the panel) until the next start, and
 * success drops the discovery cache so the new CLI is found without waiting for the TTL.
 */
export class AdapterInstallJobs {
  private readonly jobs = new Map<string, AdapterInstallJobView>();
  private running: string | undefined;

  constructor(
    private readonly plan: Planner = (adapterId) => planAgentInstall(adapterId),
    private readonly run: Runner = runAgentInstall,
  ) {}

  start(adapterId: string): AdapterInstallJobView {
    if (this.running !== undefined) {
      throw new ConflictError(`Another agent install (${this.running}) is still running; wait for it to finish.`);
    }
    let plan: AgentInstallPlan;
    try {
      plan = this.plan(adapterId);
    } catch (error) {
      if (error instanceof AgentInstallError && error.code === 'UNKNOWN_ADAPTER') throw new NotFoundError(error.message);
      if (error instanceof AgentInstallError) throw new ValidationError(error.message);
      throw error;
    }
    const job: AdapterInstallJobView = {
      adapterId,
      state: 'running',
      command: plan.display,
      startedAt: new Date().toISOString(),
      output: '',
    };
    this.jobs.set(adapterId, job);
    this.running = adapterId;
    const appendOutput = (text: string): void => {
      job.output = (job.output + text).slice(-MAX_OUTPUT_CHARS);
    };
    this.run(plan, { onOutput: appendOutput }).then(
      (result) => {
        job.output = result.output;
        this.finish(job, result.ok ? 'succeeded' : 'failed', result.exitCode, result.timedOut);
      },
      (error: unknown) => {
        appendOutput(`\n${errorMessage(error)}\n`);
        this.finish(job, 'failed', null, false);
      },
    );
    return { ...job };
  }

  get(adapterId: string): AdapterInstallJobView | undefined {
    const job = this.jobs.get(adapterId);
    return job ? { ...job } : undefined;
  }

  private finish(
    job: AdapterInstallJobView,
    state: 'succeeded' | 'failed',
    exitCode: number | null,
    timedOut: boolean,
  ): void {
    job.state = state;
    job.exitCode = exitCode;
    job.timedOut = timedOut;
    job.finishedAt = new Date().toISOString();
    if (this.running === job.adapterId) this.running = undefined;
    // Even a failed run may have placed a bin (e.g. a postinstall step failed afterwards).
    invalidateAdapterCache();
  }
}
