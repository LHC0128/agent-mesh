/**
 * Agent availability routes: re-detect (drop the discovery cache) and one-click install. An
 * install request names only an adapter id: the packages, the npm binary and the arguments all
 * come from the adapter definition (planAgentInstall), so nothing a caller sends reaches a command
 * line. web-router.ts owns dispatch and the cross-site defense.
 */
import { AdapterInstallJobs } from './adapter-install-jobs.js';
import { NotFoundError } from './mesh-errors.js';
import type { AgentMeshService } from './service.js';
import { sendJson } from './web-http.js';
import type { ApiRoute } from './web-router.js';

const INSTALL_PATH = /^\/agent-mesh\/api\/adapters\/([^/]+)\/install$/;

export function buildAdapterRoutes(
  service: Pick<AgentMeshService, 'rediscoverAdapters'>,
  jobs: AdapterInstallJobs = new AdapterInstallJobs(),
): ApiRoute[] {
  return [
    {
      method: 'POST',
      path: '/agent-mesh/api/adapters/rediscover',
      handler: ({ res }) => sendJson(res, 200, { adapters: service.rediscoverAdapters() }),
    },
    {
      method: 'POST',
      path: INSTALL_PATH,
      handler: ({ res, params: [adapterId] }) => sendJson(res, 202, { job: jobs.start(adapterId ?? '') }),
    },
    {
      method: 'GET',
      path: INSTALL_PATH,
      handler: ({ res, params: [adapterId] }) => {
        const job = jobs.get(adapterId ?? '');
        if (!job) throw new NotFoundError(`No install has run for '${adapterId}'.`);
        sendJson(res, 200, { job });
      },
    },
  ];
}
