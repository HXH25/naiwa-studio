import sharp from 'sharp';
import {Delaunay} from 'd3-delaunay';
import fs from 'node:fs/promises';
import path from 'node:path';
const W=640,H=768,clamp=x=>Math.max(0,Math.min(1,x));

export async function prepareEyes({idlePath,expressionPath,out}){
  const idle=await sharp(idlePath).ensureAlpha().raw().toBuffer();
  // The clean right eyelid at frame 40 of the inspected expression GIF.
  const lid=await sharp(expressionPath,{page:40,pages:1}).extract({left:232,top:43,width:30,height:22}).ensureAlpha().raw().toBuffer();
  // Keep the connected eyelid curve, excluding the GIF's isolated dither dots.
  const visited=new Uint8Array(30*22);let largest=[];
  for(let p=0;p<visited.length;p++){
    if(visited[p]||Math.max(lid[p*4],lid[p*4+1],lid[p*4+2])>=100)continue;
    const component=[p];visited[p]=1;
    for(let q=0;q<component.length;q++){
      const x=component[q]%30,y=Math.floor(component[q]/30);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const xx=x+dx,yy=y+dy,n=yy*30+xx;if(xx<0||xx>=30||yy<0||yy>=22||visited[n])continue;
        if(Math.max(lid[n*4],lid[n*4+1],lid[n*4+2])<100){visited[n]=1;component.push(n);}
      }
    }
    if(component.length>largest.length)largest=component;
  }
  const curve=new Set(largest);
  for(let p=0;p<visited.length;p++){
    const x=p%30,y=Math.floor(p/30);let near=curve.has(p);
    for(let dy=-1;dy<=1&&!near;dy++)for(let dx=-1;dx<=1;dx++)if(x+dx>=0&&x+dx<30&&y+dy>=0&&y+dy<22&&curve.has((y+dy)*30+x+dx))near=true;
    lid[p*4+3]=near?Math.round(255*clamp((150-Math.max(lid[p*4],lid[p*4+1],lid[p*4+2]))/75)):0;
  }
  const lidPng=await sharp(lid,{raw:{width:30,height:22,channels:4}}).png().toBuffer();
  const assets={};
  for(const [side,cx] of [['Left',281.4],['Right',360.2]]){
    const cy=112.7,eye=Buffer.alloc(W*H*4),cover=Buffer.alloc(W*H*4);
    // Harmonic interpolation across just the eye region keeps the surrounding
    // photograph's lighting continuous when the lids close.
    const left=Math.floor(cx-33),top=78,pw=67,ph=73,skin=new Float32Array(pw*ph*3),holes=[];
    for(let y=0;y<ph;y++)for(let x=0;x<pw;x++){
      const gx=left+x,gy=top+y,i=(gy*W+gx)*4,hole=Math.hypot((gx-cx)/24.5,(gy-cy)/28.5)<1;
      for(let c=0;c<3;c++)skin[(y*pw+x)*3+c]=hole||idle[i+3]<100?idle[(Math.min(139,gy)*W+320)*4+c]:idle[i+c];
      if(hole&&x>0&&y>0&&x<pw-1&&y<ph-1)holes.push((y*pw+x)*3);
    }
    for(let iteration=0;iteration<450;iteration++)for(const i of holes)for(let c=0;c<3;c++){
      const average=(skin[i-3+c]+skin[i+3+c]+skin[i-pw*3+c]+skin[i+pw*3+c])/4;
      skin[i+c]+=(average-skin[i+c])*1.65;
    }
    const alpha=(x,y)=>clamp((1-Math.hypot((x-cx)/27,(y-cy)/31))/.18);
    const points=[];
    for(let y=80;y<=148;y+=3)for(let x=Math.floor(cx-30);x<=cx+30;x+=3)points.push([x,y]);
    for(let y=80;y<148;y++)for(let x=Math.floor(cx-30);x<cx+30;x++){
      const i=(y*W+x)*4,a=alpha(x,y);
      for(let c=0;c<3;c++){
        eye[i+c]=idle[i+c];
        cover[i+c]=Math.round(skin[((y-top)*pw+x-left)*3+c]);
      }
      eye[i+3]=cover[i+3]=Math.round(a*idle[i+3]);
    }
    const triangles=Delaunay.from(points).triangles,indices=[];
    for(let i=0;i<triangles.length;i+=3){const ids=[...triangles.slice(i,i+3)];if(ids.some(j=>alpha(...points[j])>.01))indices.push(...ids);}
    const image=async(pixels,name)=>{const png=await sharp(pixels,{raw:{width:W,height:H,channels:4}}).png().toBuffer();await fs.writeFile(path.join(out,name+'.png'),png);return 'data:image/png;base64,'+png.toString('base64');};
    const anchor={x:cx,y:cy};
    assets['eye'+side]={image:await image(eye,'eye-'+side.toLowerCase()),width:W,height:H,points,indices,anchor};
    assets['eyeCover'+side]={image:await image(cover,'eye-cover-'+side.toLowerCase()),width:W,height:H,points,indices,anchor};
    let patch=sharp(lidPng).resize(38,28).blur(.4);if(side==='Left')patch=patch.flop();
    const closed=await sharp({create:{width:W,height:H,channels:4,background:'#00000000'}}).composite([{input:await patch.png().toBuffer(),left:Math.round(cx-19),top:103}]).png().toBuffer();
    await fs.writeFile(path.join(out,'eyelid-'+side.toLowerCase()+'.png'),closed);
    assets['eyelid'+side]={image:'data:image/png;base64,'+closed.toString('base64'),width:W,height:H,points,indices,anchor};
  }
  console.log('eye meshes',Object.values(assets).reduce((n,a)=>n+a.indices.length/3,0));
  return assets;
}
