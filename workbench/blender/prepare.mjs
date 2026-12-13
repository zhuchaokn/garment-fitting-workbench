import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [site,form,pose,output]=process.argv.slice(2);
const provider=pathToFileURL(resolve(site,'fit/offline-input.js'));
const {sceneInput}=await import(provider);
await writeFile(output,JSON.stringify(sceneInput(form,pose)));
