import {createAccountService} from './admin-accounts-core.mjs';
Deno.serve(createAccountService({readEnv:(name:string)=>Deno.env.get(name),readRoles:()=>Deno.env.get('ADIGUN_ADMIN_ROLES')}));
