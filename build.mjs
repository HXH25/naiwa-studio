import * as esbuild from 'esbuild';
import fs from 'node:fs/promises';
const processor=await fs.readFile(new URL('./soundtouch-processor.js',import.meta.resolve('@soundtouchjs/audio-worklet')),'utf8');
const result=await esbuild.build({entryPoints:['src/app.js'],bundle:true,format:'iife',target:'es2022',minify:true,write:false,legalComments:'inline',define:{WORKLET_SOURCE:JSON.stringify(processor)}});
const html=(await fs.readFile('src/template.html','utf8')).replace('/*STYLE*/',await fs.readFile('src/style.css','utf8')).replace('/*APP*/',()=>result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script'));
await fs.writeFile('index.html',html);
console.log('Built index.html');
