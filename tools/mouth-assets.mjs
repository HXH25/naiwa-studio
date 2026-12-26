import sharp from 'sharp';
import {Delaunay} from 'd3-delaunay';
import fs from 'node:fs/promises';
import path from 'node:path';

const clamp=x=>Math.max(0,Math.min(1,x));
function distanceToSegment(x,y,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],t=clamp(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy));
  return Math.hypot(x-a[0]-t*dx,y-a[1]-t*dy);
}
function polygonMask(x,y,polygon){
  let inside=false,distance=Infinity;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
    const a=polygon[i],b=polygon[j];
    if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
    distance=Math.min(distance,distanceToSegment(x,y,a,b));
  }
  return inside?clamp(distance/2.5):0;
}
function triangulate(points,alpha){
  const all=Delaunay.from(points).triangles,indices=[];
  for(let i=0;i<all.length;i+=3){
    const ids=[all[i],all[i+1],all[i+2]],p=ids.map(j=>points[j]);
    const center=[(p[0][0]+p[1][0]+p[2][0])/3,(p[0][1]+p[1][1]+p[2][1])/3];
    if([...p,center].some(q=>alpha(...q)>.01))indices.push(...ids);
  }
  return indices;
}

export async function prepareMouth({originalPath,idlePath,out}){
  const source=await sharp(originalPath).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const idle=await sharp(idlePath).ensureAlpha().raw().toBuffer();
  // Landmarks are measured on a 560-pixel-wide preview of the downloaded photo.
  const crop={left:250,top:200,width:270,height:185},scale=source.info.width/560;
  const polygon=[[262,238],[276,229],[350,219],[425,213],[496,207],[505,239],[507,291],[501,326],[488,351],[469,369],[432,376],[387,373],[344,363],[309,344],[282,313],[268,278]];
  const width=Math.round(crop.width*scale),height=Math.round(crop.height*scale),mouthPixels=Buffer.alloc(width*height*4);
  const skinAt=(x,y,c)=>idle[(Math.round(y)*640+Math.round(x))*4+c];
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const sx=crop.left+x/scale,sy=crop.top+y/scale;
    const i=(y*width+x)*4;
    // Map canonical preview coordinates to the original full-resolution pixels.
    const o=(Math.round(sy*scale)*source.info.width+Math.round(sx*scale))*4;
    const rgb=[source.data[o],source.data[o+1],source.data[o+2]];
    const skinBlend=.85*clamp((rgb[1]-130)/70)*clamp((rgb[0]-rgb[2]-60)/40);
    const tx=Math.max(280,Math.min(368,324+(sx-383)/250*76));
    // Use nearby original face pixels for lip color matching, keeping teeth,
    // mouth cavity and tongue pixels from the downloaded mouth photograph.
    for(let c=0;c<3;c++)mouthPixels[i+c]=Math.round(rgb[c]*(1-skinBlend)+skinAt(tx,135,c)*skinBlend);
    mouthPixels[i+3]=Math.round(255*polygonMask(sx,sy,polygon));
  }
  const mouthPng=await sharp(mouthPixels,{raw:{width,height,channels:4}}).png().toBuffer();
  const points=[];
  for(let y=0;y<=crop.height;y+=5)for(let x=0;x<=crop.width;x+=5)points.push([x,y]);
  for(const [x,y] of polygon)points.push([x-crop.left,y-crop.top]);
  const indices=triangulate(points,(x,y)=>polygonMask(x+crop.left,y+crop.top,polygon));
  // The reference is photographed obliquely: its lower lip drifts right even
  // after leveling the upper lip. Center each contour row before animating it.
  const sourceCenterX=383,sourceLipY=230,sourceHeight=150,deskew=.1;
  const levelContour=polygon.map(([x,y])=>[x,y+deskew*(x-sourceCenterX)]);
  const centerline=Array.from({length:31},(_,i)=>{
    const y=sourceLipY+i/30*sourceHeight,crossings=[];
    for(let j=0;j<levelContour.length;j++){
      const a=levelContour[j],b=levelContour[(j+1)%levelContour.length];
      if((a[1]<=y&&b[1]>y)||(b[1]<=y&&a[1]>y))crossings.push(a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]));
    }
    return crossings.length>=2?(Math.min(...crossings)+Math.max(...crossings))/2:sourceCenterX;
  });
  const mouth={image:'data:image/png;base64,'+mouthPng.toString('base64'),width:crop.width,height:crop.height,points,indices,
    crop,placement:{centerX:321,lipY:143,width:76,maxOpenHeight:50,sourceCenterX,sourceLipY,sourceHeight,deskew,centerline}};
  // Cover only the old closed-mouth line with skin interpolated from adjacent
  // rows of the same idle picture; this prevents two mouths during speech.
  const coverPixels=Buffer.alloc(640*768*4),coverPoints=[];
  function coverAlpha(x,y){const r=Math.hypot((x-324)/45,(y-146)/16);return clamp((1-r)/.2);}
  for(let y=128;y<=164;y++)for(let x=276;x<=372;x++){
    const i=(y*640+x)*4,t=(y-128)/36;
    for(let c=0;c<3;c++)coverPixels[i+c]=Math.round(skinAt(x,128,c)*(1-t)+skinAt(x,164,c)*t);
    coverPixels[i+3]=Math.round(255*coverAlpha(x,y));
  }
  for(let y=126;y<=166;y+=4)for(let x=274;x<=374;x+=4)coverPoints.push([x,y]);
  const coverPng=await sharp(coverPixels,{raw:{width:640,height:768,channels:4}}).png().toBuffer();
  const mouthCover={image:'data:image/png;base64,'+coverPng.toString('base64'),width:640,height:768,points:coverPoints,indices:triangulate(coverPoints,coverAlpha)};
  await fs.writeFile(path.join(out,'mouth.png'),mouthPng);await fs.writeFile(path.join(out,'mouth-cover.png'),coverPng);
  console.log('mouth',JSON.stringify({triangles:indices.length/3,coverTriangles:mouthCover.indices.length/3,sourceResolution:[source.info.width,source.info.height]}));
  return {mouth,mouthCover};
}
