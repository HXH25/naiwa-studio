// PCM capture + endpoint detection. Audio remains in this browser tab.
const captureSource=`class PetCapture extends AudioWorkletProcessor {
  constructor(){super();this.chunk=new Float32Array(1024);this.used=0;}
  process(inputs){const data=inputs[0]?.[0];if(data){for(let i=0;i<data.length;i++){this.chunk[this.used++]=data[i];if(this.used===1024){this.port.postMessage(this.chunk);this.used=0;}}}return true;}
}registerProcessor('pet-capture',PetCapture);`;

export class SpeechListener{
  constructor(context,{onSentence,onListening,onError,blocked}){
    Object.assign(this,{context,onSentence,onListening,onError,blocked});this.reset();this.noise=.002;this.metrics={sentences:0,frames:0};
  }
  reset(){this.pre=[];this.parts=[];this.preSamples=0;this.samples=0;this.quiet=0;this.voiced=0;this.active=false;}
  async attach(stream){
    this.stream=stream;const url=URL.createObjectURL(new Blob([captureSource],{type:'application/javascript'}));
    try{await this.context.audioWorklet.addModule(url);}finally{URL.revokeObjectURL(url);}
    this.node=new AudioWorkletNode(this.context,'pet-capture');this.node.port.onmessage=e=>this.ingest(e.data);
    this.source=this.context.createMediaStreamSource(stream);this.silent=this.context.createGain();this.silent.gain.value=0;
    this.source.connect(this.node).connect(this.silent).connect(this.context.destination);
    stream.getAudioTracks().forEach(track=>track.addEventListener('ended',()=>this.onError('麦克风已断开，请重新打开页面。')));
  }
  ingest(chunk){
    this.metrics.frames++;if(this.blocked()||document.hidden){this.reset();return;}
    const sr=this.context.sampleRate,seconds=chunk.length/sr;
    let sum=0;for(const v of chunk)sum+=v*v;const rms=Math.sqrt(sum/chunk.length);
    const threshold=Math.max(.008,Math.min(.035,this.noise*3));
    const loud=rms>threshold;
    if(!this.active){
      this.pre.push(chunk.slice());this.preSamples+=chunk.length;
      while(this.preSamples>sr*.22&&this.pre.length>1)this.preSamples-=this.pre.shift().length;
      if(!loud){this.noise=this.noise*.985+Math.min(rms,.025)*.015;return;}
      this.active=true;this.parts=this.pre;this.samples=this.preSamples;this.pre=[];this.preSamples=0;this.onListening(true);
    }else{this.parts.push(chunk.slice());this.samples+=chunk.length;}
    if(loud){this.quiet=0;this.voiced+=seconds;}else this.quiet+=seconds;
    if(this.quiet>.78||this.samples>sr*12){
      const parts=this.parts,voiced=this.voiced;
      const length=Math.max(0,this.samples-Math.floor(Math.max(0,this.quiet-.16)*sr));
      this.reset();this.onListening(false);
      if(voiced<.18||length<sr*.24)return;
      const buffer=this.context.createBuffer(1,length,sr),data=buffer.getChannelData(0);let offset=0;
      for(const p of parts){const n=Math.min(p.length,length-offset);if(n<=0)break;data.set(p.subarray(0,n),offset);offset+=n;}
      this.metrics.sentences++;this.onSentence(buffer);
    }
  }
  stop(){this.reset();this.node?.disconnect();this.source?.disconnect();this.stream?.getTracks().forEach(t=>t.stop());}
}
