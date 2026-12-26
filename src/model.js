import * as THREE from 'three';
import assets from './assets.js';

const clamp=x=>Math.max(0,Math.min(1,x));
const ease=x=>{x=clamp(x);return x*x*(3-2*x);};
const damp=(a,b,dt,tau)=>a+(b-a)*(1-Math.exp(-dt/tau));

// Every visible surface is a triangulated reference image. Facial overlays share
// one deformation so that eyes, cheeks and mouth stay attached when the head moves.
export async function createImagePet(scene){
  const group=new THREE.Group();scene.add(group);
  const loader=new THREE.TextureLoader(),meshes={};
  const names=['idle','laugh','mouthCover','mouth','eyeCoverLeft','eyeCoverRight','eyeLeft','eyeRight','eyelidLeft','eyelidRight'];
  for(const name of names){
    const a=assets[name],geometry=new THREE.BufferGeometry(),positions=[],uv=[];
    for(const [x,y] of a.points){positions.push((x-a.width/2)/100,(a.height/2-y)/100,0);uv.push(x/a.width,1-y/a.height);}
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setIndex(a.indices);
    const texture=await loader.loadAsync(a.image);texture.colorSpace=THREE.SRGBColorSpace;
    const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,alphaTest:.005,depthWrite:false,depthTest:false,side:THREE.DoubleSide});
    const mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=false;
    mesh.renderOrder=name==='idle'?1:name==='laugh'?2:name==='mouth'?7:name.startsWith('eyelid')?6:name.startsWith('eye')&&!name.startsWith('eyeCover')?5:3;
    mesh.userData.base=Float32Array.from(positions);group.add(mesh);meshes[name]=mesh;
  }
  let blend=0,mouthOpening=0,age=0,speechAge=0,speechWeight=0,wasTalking=false;
  let mouthRoundness=.25,previousLevel=0,accent=0,quiet=0,blinkStart=-99,nextBlink=2.6,blinkCount=0;
  let blinkLeft=0,blinkRight=0,headTilt=0,headNod=0,cheekLift=0,browLift=0,gazeX=0;
  const triggerBlink=()=>{blinkStart=age;blinkCount++;nextBlink=age+3.2+(Math.sin(blinkCount*2.399)+1)*.85;};
  function blinkAt(elapsed){
    if(elapsed<0||elapsed>.25)return 0;
    if(elapsed<.075)return ease(elapsed/.075);
    if(elapsed<.115)return 1;
    return 1-ease((elapsed-.115)/.135);
  }
  function idleWarp(x,y,t){
    const height=clamp((y+3.2)/6.4),belly=Math.exp(-(((y+.2)/1.4)**2));
    return [x*(1+Math.sin(t*2)*.006*belly)+Math.sin(t*1.3)*.015*height,y+Math.sin(t*2)*.018*height];
  }
  function faceWarp(x,y,t){
    const weight=THREE.MathUtils.smoothstep(y,1.25,2.35);
    const cheek=Math.exp(-(((Math.abs(x)-.48)/.34)**2+((y-2.25)/.42)**2));
    const yy=y+cheekLift*cheek,dy=yy-1.25;
    const rx=x*Math.cos(headTilt)-dy*Math.sin(headTilt);
    const ry=1.25+x*Math.sin(headTilt)+dy*Math.cos(headTilt)+headNod;
    return idleWarp(x+(rx-x)*weight,yy+(ry-yy)*weight,t);
  }
  function update(t,dt,{laughing=false,talking=false,level=0,roundness=.25,blinkOverride=null}={}){
    age+=dt;
    if(talking&&!wasTalking){speechAge=0;nextBlink=Math.min(nextBlink,age+.32);}
    if(talking)speechAge+=dt;
    wasTalking=talking;
    speechWeight=damp(speechWeight,talking&&!laughing?1:0,dt,.16);
    accent=Math.max(accent*Math.exp(-dt/.18),talking?clamp((level-previousLevel)*3):0);previousLevel=level;
    quiet=talking&&level<.055?quiet+dt:0;
    if(!laughing&&(age>=nextBlink||(quiet>.18&&age-blinkStart>1.1)))triggerBlink();
    blinkLeft=blinkOverride===null?blinkAt(age-blinkStart):clamp(blinkOverride);
    blinkRight=blinkOverride===null?blinkAt(age-blinkStart-.012):clamp(blinkOverride);
    headTilt=speechWeight*(Math.sin(speechAge*1.85)*.017+Math.sin(speechAge*3.1)*.005);
    headNod=speechWeight*(Math.sin(speechAge*3.7)*.018-accent*.035);
    cheekLift=speechWeight*(.014+.026*level);
    browLift=speechWeight*(.018+.025*accent);
    gazeX=speechWeight*Math.sin(speechAge*1.4)*.012;
    mouthRoundness=damp(mouthRoundness,talking?clamp(roundness):.25,dt,.075);
    blend=damp(blend,laughing?1:0,dt,.05);
    meshes.idle.material.opacity=1-blend;meshes.laugh.material.opacity=blend;
    meshes.idle.visible=blend<.998;meshes.laugh.visible=blend>.002;
    const target=talking&&!laughing?Math.pow(clamp((level-.045)/.80),.75):0;
    mouthOpening=damp(mouthOpening,target,dt,target>mouthOpening?.035:.065);
    const overlaysVisible=!laughing&&blend<.03;
    const mouthVisible=overlaysVisible&&mouthOpening>.025;
    meshes.mouth.visible=meshes.mouthCover.visible=mouthVisible;
    meshes.mouth.material.opacity=meshes.mouthCover.material.opacity=Math.min(1,mouthOpening/.09);
    for(const name of ['idle','laugh']){
      const m=meshes[name],pos=m.geometry.attributes.position,b=m.userData.base;
      for(let i=0;i<pos.count;i++){
        const x=b[i*3],y=b[i*3+1];
        if(name==='idle'){const [wx,wy]=faceWarp(x,y,t);pos.setXYZ(i,wx,wy,0);}
        else{
          const height=clamp((y+3.2)/6.4),belly=Math.exp(-(((y+.2)/1.4)**2));
          const pulse=laughing?Math.sin(t*17)*(.018+Math.min(level,.2)*.17):Math.sin(t*2)*.006;
          const sway=laughing?Math.sin(t*7)*.12*height**1.7:Math.sin(t*1.3)*.015*height;
          const squash=laughing?Math.sin(t*17)*.045*height:Math.sin(t*2)*.018*height;
          pos.setXYZ(i,x*(1+pulse*belly)+sway,y+squash,0);
        }
      }
      pos.needsUpdate=true;
    }
    for(const name of names.filter(n=>n!=='idle'&&n!=='laugh'&&n!=='mouth')){
      const mesh=meshes[name],pos=mesh.geometry.attributes.position,base=mesh.userData.base;
      const isEye=name==='eyeLeft'||name==='eyeRight',isLid=name.startsWith('eyelid');
      const blink=name.endsWith('Left')?blinkLeft:blinkRight;
      if(name!=='mouthCover')mesh.visible=overlaysVisible;
      if(isEye)mesh.material.opacity=1-ease((blink-.68)/.25);
      if(isLid)mesh.material.opacity=ease((blink-.55)/.35);
      for(let i=0;i<pos.count;i++){
        let x=base[i*3],y=base[i*3+1];
        if(isEye||isLid){
          const a=assets[name].anchor,cx=(a.x-320)/100,cy=(384-a.y)/100;
          x=cx+(x-cx)*(1+.025*speechWeight)+gazeX;
          if(isEye)y=cy+(y-cy)*(1+.07*accent-.12*speechWeight*mouthOpening)*(1-.94*blink)-.055*blink;
          y+=browLift;
        }
        const [wx,wy]=faceWarp(x,y,t);pos.setXYZ(i,wx,wy,.01);
      }
      pos.needsUpdate=true;
    }
    const mouth=assets.mouth,p=mouth.placement,pos=meshes.mouth.geometry.attributes.position;
    for(let i=0;i<pos.count;i++){
      const sx=mouth.points[i][0]+mouth.crop.left,sy=mouth.points[i][1]+mouth.crop.top;
      const depth=(sy+p.deskew*(sx-p.sourceCenterX)-p.sourceLipY)/p.sourceHeight;
      const row=clamp(depth)*(p.centerline.length-1),index=Math.floor(row);
      const rowCenter=THREE.MathUtils.lerp(p.centerline[index],p.centerline[Math.min(index+1,p.centerline.length-1)],row-index);
      const horizontal=(sx-rowCenter)/250;
      const width=(.96+.04*mouthOpening)*(1-.30*mouthRoundness);
      const x=(p.centerX-320+horizontal*p.width*width)/100;
      const cornerLift=.032*speechWeight*(1-mouthRoundness)*clamp(Math.abs(horizontal)*2)**1.7;
      const y=(384-p.lipY)/100-.02*Math.max(0,1-(horizontal*2)**2)+cornerLift-depth*p.maxOpenHeight/100*(.04+.96*mouthOpening)*(1-.12*mouthRoundness);
      const [wx,wy]=faceWarp(x,y,t);pos.setXYZ(i,wx,wy,.02);
    }
    pos.needsUpdate=true;
    group.rotation.z=laughing?Math.sin(t*6)*.025:Math.sin(t*.8)*.002;
  }
  return {group,meshes,update,bodyMeshes:[meshes.idle,meshes.laugh],
    mouthState:()=>({mouthOpening,mouthVisible:meshes.mouth.visible,mouthTriangles:assets.mouth.indices.length/3,mouthRoundness,blinkLeft,blinkRight,blinkCount,headTilt,headNod,cheekLift}),
    triangles:Object.values(assets).filter(x=>x.indices).reduce((n,a)=>n+a.indices.length/3,0)};
}
