import platform, {Sandbox} from './worker-platform.mjs';

export {Sandbox};
export {AdminApprovalLedger} from './admin-approval-ledger.mjs';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const host = env.ADIGUN_ADMIN_HOST || 'admin.hephzibahbehulah.com';
    if (url.hostname !== host) {
      return new Response('Not found', {
        status: 404,
        headers: {'cache-control': 'no-store', 'x-robots-tag': 'noindex'},
      });
    }
    if (['/', '/index.html', '/adigun-control', '/adigun-contol'].includes(url.pathname)) {
      url.pathname = '/_hb/operations/index.html';
      request = new Request(url, request);
    }
    return platform.fetch(request, env, ctx);
  },
};
