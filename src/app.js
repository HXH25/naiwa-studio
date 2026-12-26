import * as THREE from 'three';
import assets from './assets.js';
import {createImagePet} from './model.js';
import {SpeechListener} from './listener.js';
import {transformVoice,presets} from './voice.js';

const status=document.querySelector('#status');
const say=text=>{status.textContent=text;};
const ctx=new AudioContext({latencyHint:'interactive'});
let state='idle',micReady=false,micError='',source=null,generation=0,cooldown=0,laughBuffer,pet;
let lastOutputDuration=0,playbacks=0,repeats=0,disposed=false;
const analyser=ctx.createAnalyser();analyser.fftSize=512;analyser.connect(ctx.destination);
const samples=new Float32Array(analyser.fftSize);
const spectrum=new Float32Array(analyser.frequencyBinCount);
const idleStatus=()=>say(micError||(micReady?(ctx.state==='running'?'在听，试着说句话':'轻触奶蛙，即可唤醒浏览器声音'):'正在申请麦克风权限…'));
function stopPlayback(){generation++;if(source){source.onended=null;try{source.stop();}catch{}source.disconnect();source=null;}state='idle';listener.reset();cooldown=performance.now()+550;}
function play(buffer,nextState){
  stopPlayback();state=nextState;lastOutputDuration=buffer.duration;playbacks++;
  source=ctx.createBufferSource();source.buffer=buffer;source.connect(analyser);
  source.onended=()=>{source?.disconnect();source=null;state='idle';cooldown=performance.now()+600;listener.reset();idleStatus();};
  source.start();say(nextState==='laughing'?'哈哈哈哈哈哈…':'奶蛙在学你说话');
}
async function repeat(buffer){
  if(state!=='idle'||disposed)return;
  state='processing';say('奶蛙记住了…');const ticket=++generation;
  try{
    const result=await transformVoice(buffer,presets.buffalo);
    if(ticket!==generation||disposed)return;
    await ctx.resume();if(ticket!==generation||disposed)return;
    repeats++;play(result,'talking');
  }catch(error){if(ticket!==generation)return;state='idle';cooldown=performance.now()+500;say('这句没听清，再说一次吧');console.error('Voice processing failed:',error);}
}
const listener=new SpeechListener(ctx,{
  onSentence:repeat,
  onListening:active=>{if(state==='idle'){if(active)say('听着呢…');else idleStatus();}},
  onError:message=>{micReady=false;micError=message;idleStatus();},
  blocked:()=>state!=='idle'||performance.now()<cooldown||ctx.state!=='running'
});

// Request immediately on load. No custom permission button or recording button.
const microphone=(async()=>{
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw new Error('INSECURE');
    const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});
    if(disposed){stream.getTracks().forEach(t=>t.stop());return;}
    await listener.attach(stream);micReady=true;micError='';
    ctx.resume().catch(()=>{});idleStatus();
  }catch(error){
    listener.stop();micReady=false;
    micError=error.name==='NotAllowedError'?'麦克风未获授权，可在浏览器地址栏中允许':error.name==='NotFoundError'?'未找到麦克风，点奶蛙仍可大笑':error.message==='INSECURE'?'请用启动文件打开，浏览器才能申请麦克风':'麦克风暂不可用，点奶蛙仍可大笑';
    idleStatus();
  }
})();
ctx.addEventListener('statechange',()=>{if(state==='idle')idleStatus();});
const LAUGH_SECONDS=3;
const laughReady=fetch(assets.laughAudio).then(r=>r.arrayBuffer()).then(b=>ctx.decodeAudioData(b)).then(original=>{
  const length=Math.min(original.length,Math.round(original.sampleRate*LAUGH_SECONDS));
  const clip=ctx.createBuffer(original.numberOfChannels,length,original.sampleRate);
  const fadeIn=Math.round(original.sampleRate*.01),fadeOut=Math.round(original.sampleRate*.12);
  for(let channel=0;channel<original.numberOfChannels;channel++){
    const data=clip.getChannelData(channel);data.set(original.getChannelData(channel).subarray(0,length));
    for(let i=0;i<length;i++)data[i]*=Math.min(1,i/fadeIn,(length-1-i)/fadeOut);
  }
  return laughBuffer=clip;
});
async function laugh(){
  if(state==='laughing'||disposed)return;
  stopPlayback();state='loading';say('');
  try{await ctx.resume();await laughReady;if(disposed||state!=='loading')return;play(laughBuffer,'laughing');}
  catch(error){state='idle';say('笑声暂时无法播放，请刷新页面');console.error(error);}
}

async function main(){
  const renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0,0);
  const canvas=renderer.domElement;canvas.setAttribute('aria-label','奶蛙，轻触会捧腹大笑');canvas.tabIndex=0;
  document.querySelector('#stage').append(canvas);
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-5,5,5,-5,.1,100);camera.position.z=10;
  pet=await createImagePet(scene);
  function resize(){
    const w=innerWidth,h=innerHeight,aspect=w/h,viewHeight=Math.max(10,5.8/aspect);
    camera.top=viewHeight/2;camera.bottom=-viewHeight/2;camera.right=viewHeight*aspect/2;camera.left=-camera.right;camera.updateProjectionMatrix();renderer.setSize(w,h);
    const shadow=document.querySelector('#shadow');shadow.style.top=(.5+3.2/viewHeight)*h+'px';shadow.style.width=3.3/viewHeight*h+'px';
  }
  resize();addEventListener('resize',resize);
  const raycaster=new THREE.Raycaster(),point=new THREE.Vector2();
  function hit(event){point.set(event.clientX/innerWidth*2-1,1-event.clientY/innerHeight*2);raycaster.setFromCamera(point,camera);return raycaster.intersectObjects(pet.bodyMeshes.filter(m=>m.visible)).length>0;}
  canvas.addEventListener('pointermove',event=>canvas.style.cursor=hit(event)?'pointer':'default');
  canvas.addEventListener('pointerup',event=>{if(hit(event))laugh();});
  canvas.addEventListener('keydown',event=>{if(event.key===' '||event.key==='Enter'){event.preventDefault();laugh();}});
  // Browsers may require a native gesture before audio playback; the pet itself
  // provides it, without adding any controls to the page.
  addEventListener('pointerdown',()=>ctx.resume().catch(()=>{}));
  let previous=performance.now(),level=0,previewMouth=null,previewFace=null,roundness=.25;
  renderer.setAnimationLoop(now=>{
    const dt=Math.min(.05,(now-previous)/1000);previous=now;
    analyser.getFloatTimeDomainData(samples);let rms=0;for(const v of samples)rms+=v*v;
    level+=(Math.min(1,Math.sqrt(rms/samples.length)*4)-level)*.3;
    if(state==='talking'){
      analyser.getFloatFrequencyData(spectrum);let low=0,high=0;
      for(let i=1;i<spectrum.length;i++){const hz=i*ctx.sampleRate/analyser.fftSize,power=10**(spectrum[i]/10);if(hz>=150&&hz<850)low+=power;else if(hz>=850&&hz<3500)high+=power;}
      // Coarse acoustic shape control, not phoneme recognition: low resonances
      // favor a rounded opening; brighter speech broadens the mouth.
      const target=Math.max(0,Math.min(1,(low/(low+high+1e-9)-.35)/.65));roundness+=(target-roundness)*.25;
    }
    const visual=previewFace??(previewMouth===null?{laughing:state==='laughing',talking:state==='talking',level,roundness}:{talking:true,level:previewMouth,roundness:.25});
    pet.update(now/1000,dt,visual);renderer.render(scene,camera);
  });
  const stats=()=>({state,micReady,audioState:ctx.state,micError,triangles:pet.triangles,playbacks,repeats,lastOutputDuration,...listener.metrics,...pet.mouthState()});
  window.naiwa={stats};
  if(new URLSearchParams(location.search).has('test'))window.naiwaTest={stats,stop:()=>{stopPlayback();idleStatus();},
    previewMouth:value=>{previewMouth=value;},
    previewFace:value=>{previewFace=value;},
    ingest:values=>listener.ingest(Float32Array.from(values)),clearCooldown:()=>{cooldown=0;},sampleRate:ctx.sampleRate,
    transform:async values=>{const b=ctx.createBuffer(1,values.length,ctx.sampleRate);b.getChannelData(0).set(values);const out=await transformVoice(b,presets.buffalo);return {samples:Array.from(out.getChannelData(0)),sampleRate:out.sampleRate};}};
}
main().catch(error=>{say('画面加载失败，请使用支持 WebGL 的浏览器');console.error(error);});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){stopPlayback();listener.stream?.getTracks().forEach(t=>t.enabled=false);}
  else{listener.stream?.getTracks().forEach(t=>t.enabled=true);listener.reset();cooldown=performance.now()+500;idleStatus();}
});
addEventListener('pagehide',()=>{disposed=true;stopPlayback();listener.stop();ctx.close();});
addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
