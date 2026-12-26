import * as THREE from 'three';
import assets from './assets.js';

// Image-textured Delaunay meshes; all visible features come from the references.
export async function createImagePet(scene){
  const group=new THREE.Group();scene.add(group);
  const loader=new THREE.TextureLoader(),meshes={};
  for(const name of ['idle','laugh','mouthCover','mouth']){
    const a=assets[name],geometry=new THREE.BufferGeometry(),positions=[],uv=[];
    for(const [x,y] of a.points){positions.push((x-a.width/2)/100,(a.height/2-y)/100,0);uv.push(x/a.width,1-y/a.height);}
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setIndex(a.indices);
    const texture=await loader.loadAsync(a.image);texture.colorSpace=THREE.SRGBColorSpace;
    const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,alphaTest:.005,depthWrite:false,depthTest:false,side:THREE.DoubleSide});
    const mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=false;mesh.renderOrder={idle:1,laugh:2,mouthCover:3,mouth:4}[name];
    mesh.userData.base=Float32Array.from(positions);group.add(mesh);meshes[name]=mesh;
  }
  let blend=0,mouthOpening=0;
  function idleWarp(x,y,t){
    const height=Math.max(0,Math.min(1,(y+3.2)/6.4)),belly=Math.exp(-(((y+.2)/1.4)**2));
    return [x*(1+Math.sin(t*2)*.006*belly)+Math.sin(t*1.3)*.015*height,y+Math.sin(t*2)*.018*height];
  }
  function update(t,dt,{laughing=false,talking=false,level=0}={}){
    blend+=((laughing?1:0)-blend)*(1-Math.exp(-dt*20));
    meshes.idle.material.opacity=1-blend;meshes.laugh.material.opacity=blend;
    meshes.idle.visible=blend<.998;meshes.laugh.visible=blend>.002;
    const target=talking&&!laughing?Math.pow(Math.max(0,Math.min(1,(level-.045)/.80)),.75):0;
    mouthOpening+=(target-mouthOpening)*(1-Math.exp(-dt/(target>mouthOpening?.035:.065)));
    const mouthVisible=!laughing&&blend<.03&&mouthOpening>.025;
    meshes.mouth.visible=meshes.mouthCover.visible=mouthVisible;
    const opacity=Math.min(1,mouthOpening/.09);
    meshes.mouth.material.opacity=meshes.mouthCover.material.opacity=opacity;
    for(const name of ['idle','laugh']){
      const m=meshes[name];
      const pos=m.geometry.attributes.position,b=m.userData.base;
      const isLaugh=name==='laugh'&&laughing;
      const pulse=isLaugh?Math.sin(t*17)*(.018+Math.min(level,.2)*.17):Math.sin(t*2)*.006;
      for(let i=0;i<pos.count;i++){
        const x=b[i*3],y=b[i*3+1],height=Math.max(0,Math.min(1,(y+3.2)/6.4));
        const belly=Math.exp(-(((y+.2)/1.4)**2));
        const sway=isLaugh?Math.sin(t*7)*.12*height**1.7:Math.sin(t*1.3)*.015*height;
        const squash=isLaugh?Math.sin(t*17)*.045*height:Math.sin(t*2)*.018*height;
        pos.setXYZ(i,x*(1+pulse*belly)+sway,y+squash,0);
      }
      pos.needsUpdate=true;
    }
    // The mouth and its skin cover follow the same head motion as the idle mesh.
    const cover=meshes.mouthCover.geometry.attributes.position,base=meshes.mouthCover.userData.base;
    for(let i=0;i<cover.count;i++){const [x,y]=idleWarp(base[i*3],base[i*3+1],t);cover.setXYZ(i,x,y,.01);}cover.needsUpdate=true;
    const mouth=assets.mouth,p=mouth.placement,pos=meshes.mouth.geometry.attributes.position;
    for(let i=0;i<pos.count;i++){
      const sx=mouth.points[i][0]+mouth.crop.left,sy=mouth.points[i][1]+mouth.crop.top;
      const depth=(sy+p.deskew*(sx-p.sourceCenterX)-p.sourceLipY)/p.sourceHeight;
      const row=Math.max(0,Math.min(p.centerline.length-1,depth*(p.centerline.length-1))),index=Math.floor(row);
      const rowCenter=THREE.MathUtils.lerp(p.centerline[index],p.centerline[Math.min(index+1,p.centerline.length-1)],row-index);
      const horizontal=(sx-rowCenter)/250;
      const x=(p.centerX-320+horizontal*p.width*(.94+.06*mouthOpening))/100;
      // Pin the upper lip; lower lip and tongue descend with the audio envelope.
      const y=(384-p.lipY)/100-.02*Math.max(0,1-(horizontal*2)**2)-depth*p.maxOpenHeight/100*(.04+.96*mouthOpening);
      const [wx,wy]=idleWarp(x,y,t);pos.setXYZ(i,wx,wy,.02);
    }
    pos.needsUpdate=true;
    group.rotation.z=laughing?Math.sin(t*6)*.025:Math.sin(t*.8)*.002;
  }
  return {group,meshes,update,bodyMeshes:[meshes.idle,meshes.laugh],
    mouthState:()=>({mouthOpening,mouthVisible:meshes.mouth.visible,mouthTriangles:assets.mouth.indices.length/3}),
    triangles:Object.values(assets).filter(x=>x.indices).reduce((n,a)=>n+a.indices.length/3,0)};
}
