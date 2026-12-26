import * as THREE from 'three';
import assets from './assets.js';

// Image-textured Delaunay meshes; all visible features come from the references.
export async function createImagePet(scene){
  const group=new THREE.Group();scene.add(group);
  const loader=new THREE.TextureLoader(),meshes={};
  for(const name of ['idle','laugh']){
    const a=assets[name],geometry=new THREE.BufferGeometry(),positions=[],uv=[];
    for(const [x,y] of a.points){positions.push((x-a.width/2)/100,(a.height/2-y)/100,0);uv.push(x/a.width,1-y/a.height);}
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setIndex(a.indices);
    const texture=await loader.loadAsync(a.image);texture.colorSpace=THREE.SRGBColorSpace;
    const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,alphaTest:.025,depthWrite:false,side:THREE.DoubleSide});
    const mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=false;mesh.renderOrder=name==='laugh'?2:1;
    mesh.userData.base=Float32Array.from(positions);group.add(mesh);meshes[name]=mesh;
  }
  let blend=0;
  function update(t,dt,{laughing=false,talking=false,level=0}={}){
    blend+=((laughing?1:0)-blend)*(1-Math.exp(-dt*20));
    meshes.idle.material.opacity=1-blend;meshes.laugh.material.opacity=blend;
    meshes.idle.visible=blend<.998;meshes.laugh.visible=blend>.002;
    for(const [name,m] of Object.entries(meshes)){
      const pos=m.geometry.attributes.position,b=m.userData.base;
      const isLaugh=name==='laugh'&&laughing;
      const pulse=isLaugh?Math.sin(t*17)*(.018+Math.min(level,.2)*.17):Math.sin(t*2)*.006;
      for(let i=0;i<pos.count;i++){
        const x=b[i*3],y=b[i*3+1],height=Math.max(0,Math.min(1,(y+3.2)/6.4));
        const belly=Math.exp(-(((y+.2)/1.4)**2)),mouth=Math.exp(-((x/.5)**2+((y-2.35)/.25)**2));
        const sway=isLaugh?Math.sin(t*7)*.12*height**1.7:Math.sin(t*1.3)*.015*height;
        const squash=isLaugh?Math.sin(t*17)*.045*height:Math.sin(t*2)*.018*height;
        pos.setXYZ(i,x*(1+pulse*belly)+sway,y+squash-(talking?mouth*level*.75:0),0);
      }
      pos.needsUpdate=true;
    }
    group.rotation.z=laughing?Math.sin(t*6)*.025:Math.sin(t*.8)*.002;
  }
  return {group,meshes,update,triangles:Object.values(assets).filter(x=>x.indices).reduce((n,a)=>n+a.indices.length/3,0)};
}
