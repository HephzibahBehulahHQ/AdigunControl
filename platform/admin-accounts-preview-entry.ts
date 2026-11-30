import {createAccountService} from './admin-accounts-core.mjs';

const accessAudience = '__PREVIEW_ACCESS_AUDIENCE__';
if (!/^[a-f0-9]{64}$/.test(accessAudience)) throw new Error('The Admin preview Access audience is required.');
const isolatedPreview = Boolean(Deno.env.get('ADIGUN_ISOLATED_PREVIEW_REF'));
Deno.serve(createAccountService({readEnv:(name:string)=>Deno.env.get(name),readRoles:()=>Deno.env.get('ADIGUN_ADMIN_ROLES'),accessAudience,readOnly:!isolatedPreview,isolatedPreview}));
