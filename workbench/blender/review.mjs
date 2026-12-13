import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [site,form,pose,source,result,output]=process.argv.slice(2);
const provider=pathToFileURL(resolve(site,'fit/offline-input.js'));
const {inspectFit}=await import(provider);
const [{panels:seed},{panels:snapshot}]=await Promise.all([source,result].map(async name=>JSON.parse(await readFile(name,'utf8'))));
await writeFile(output,JSON.stringify(inspectFit(form,pose,seed,snapshot)));
