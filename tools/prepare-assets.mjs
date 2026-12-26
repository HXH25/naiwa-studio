import sharp from 'sharp';
import {Delaunay} from 'd3-delaunay';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepareMouth} from './mouth-assets.mjs';
import {prepareEyes} from './eye-assets.mjs';
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const root=path.join(project,'assets/original');
const out=path.join(project,'assets');
await fs.mkdir(out,{recursive:true});
const W=640,H=768;
const assets={};
for(const [name,file,removeWhite] of [['idle','naiwa-reference.webp',false],['laugh','naiwa-laugh-up.webp',true]]){
  const {data,info}=await sharp(path.join(root,file)).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const w=info.width,h=info.height;
  if(removeWhite){
    // Flood-fill only background connected to the image boundary. Teeth stay intact.
    const seen=new Uint8Array(w*h),queue=new Int32Array(w*h);let head=0,tail=0;
    const visit=(x,y)=>{if(x<0||y<0||x>=w||y>=h)return;const p=y*w+x;if(seen[p])return;seen[p]=1;const i=p*4;
      const lo=Math.min(data[i],data[i+1],data[i+2]),hi=Math.max(data[i],data[i+1],data[i+2]);
      if(lo>172&&hi-lo<52){data[i+3]=0;queue[tail++]=p;}};
    for(let x=0;x<w;x++){visit(x,0);visit(x,h-1);}for(let y=0;y<h;y++){visit(0,y);visit(w-1,y);}
    while(head<tail){const p=queue[head++],x=p%w,y=Math.floor(p/w);visit(x-1,y);visit(x+1,y);visit(x,y-1);visit(x,y+1);}
  }
  let x0=w,y0=h,x1=0,y1=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){if(data[(y*w+x)*4+3]>100){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}}
  const cut=await sharp(data,{raw:{width:w,height:h,channels:4}}).extract({left:x0,top:y0,width:x1-x0+1,height:y1-y0+1}).resize({height:640}).png().toBuffer();
  const m=await sharp(cut).metadata();
  const png=await sharp({create:{width:W,height:H,channels:4,background:'#00000000'}}).composite([{input:cut,left:Math.round((W-m.width)/2),top:64}]).png().toBuffer();
  await fs.writeFile(path.join(out,name+'.png'),png);
  const pixels=await sharp(png).raw().toBuffer();
  const alpha=(x,y)=>pixels[(Math.max(0,Math.min(H-1,Math.round(y)))*W+Math.max(0,Math.min(W-1,Math.round(x))))*4+3];
  const points=[];
  for(let y=0;y<=H;y+=16)for(let x=0;x<=W;x+=16)points.push([x,y]);
  // Add denser samples along the original image silhouette.
  for(let y=4;y<H-4;y+=5)for(let x=4;x<W-4;x+=5){if(alpha(x,y)>80&&[[-4,0],[4,0],[0,-4],[0,4]].some(([a,b])=>alpha(x+a,y+b)<80))points.push([x,y]);}
  const d=Delaunay.from(points),indices=[];
  for(let i=0;i<d.triangles.length;i+=3){const ids=Array.from(d.triangles.slice(i,i+3)),p=ids.map(j=>points[j]);
    if([...p,[(p[0][0]+p[1][0]+p[2][0])/3,(p[0][1]+p[1][1]+p[2][1])/3],[(p[0][0]+p[1][0])/2,(p[0][1]+p[1][1])/2],[(p[1][0]+p[2][0])/2,(p[1][1]+p[2][1])/2],[(p[2][0]+p[0][0])/2,(p[2][1]+p[0][1])/2]].some(q=>alpha(...q)>3))indices.push(...ids);
  }
  assets[name]={image:'data:image/png;base64,'+png.toString('base64'),width:W,height:H,points,indices};
  console.log(name,JSON.stringify({crop:[x0,y0,x1,y1],triangles:indices.length/3,imageBytes:png.length}));
}
Object.assign(assets,await prepareMouth({originalPath:path.join(root,'naiwa-mouth-original.jpg'),idlePath:path.join(out,'idle.png'),out}));
Object.assign(assets,await prepareEyes({idlePath:path.join(out,'idle.png'),expressionPath:path.join(root,'naiwa-expression-reference.gif'),out}));
await fs.copyFile(path.join(root,'naiwa-original-laugh.mp3'),path.join(out,'laugh.mp3'));
assets.laughAudio='data:audio/mpeg;base64,'+(await fs.readFile(path.join(root,'naiwa-original-laugh.mp3'))).toString('base64');
await fs.writeFile(path.join(project,'src/assets.js'),'export default '+JSON.stringify(assets)+';\n');
