import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {adminDeployments,adminDeploymentConfiguration} from './admin-deployment-config.mjs';
export {adminDeploymentConfiguration};
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const[target,mode='stage',...extra]=process.argv.slice(2);
  if(!Object.hasOwn(adminDeployments,target)||!['stage','route'].includes(mode)||extra.length)throw Error('Usage: node platform/admin-deployment.mjs <preview|production> [stage|route]');
  const base=JSON.parse(fs.readFileSync(new URL('../wrangler.json',import.meta.url),'utf8'));
  const config=adminDeploymentConfiguration(base,target,{route:mode==='route'});
  fs.writeFileSync(new URL('../wrangler.generated-'+target+'.json',import.meta.url),JSON.stringify(config,null,2)+'\n');
  console.log('Prepared '+target+' proposal for '+config.name+' ('+mode+'). Verify live profile compatibility before publishing.');
}
