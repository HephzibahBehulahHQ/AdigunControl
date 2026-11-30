import {DurableObject} from 'cloudflare:workers';
import {executeApproval} from '../../platform/admin-approvals.mjs';

export class AdminApprovalLedger extends DurableObject {
  async fetch(request) {
    if (request.method !== 'POST' || !this.env.ADIGUN_GITHUB_APPROVAL_TOKEN) {
      return new Response('Unavailable', {status: 503});
    }
    const decision = await request.json();
    return executeApproval(this.ctx.storage, this.env.ADIGUN_GITHUB_APPROVAL_TOKEN, decision);
  }
}
