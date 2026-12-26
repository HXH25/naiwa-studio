import {processOffline} from '@soundtouchjs/audio-worklet';

// Bundled locally; no audio is uploaded to a service.
const processorUrl=URL.createObjectURL(new Blob([WORKLET_SOURCE],{type:'application/javascript'}));
export const presets={
  buffalo:{pitch:-4.5,speed:.94,grit:.20,bass:4.5,name:'低沉沙哑 · 近似'},
  laugh:{pitch:-2.5,speed:1.08,grit:.28,bass:3.5,name:'夸张大笑 · 近似'},
  original:{pitch:0,speed:1,grit:0,bass:0,name:'原声'}
};
export async function transformVoice(input,p) {
  if(input.duration>60)throw new Error('请使用 60 秒以内的录音。');
  // Tail padding lets the time-stretcher flush the final syllable.
  const padded=new AudioBuffer({numberOfChannels:input.numberOfChannels,length:input.length+Math.ceil(input.sampleRate*.4),sampleRate:input.sampleRate});
  for(let c=0;c<input.numberOfChannels;c++)padded.getChannelData(c).set(input.getChannelData(c));
  const pitched=await processOffline({input:padded,processorUrl,pitchSemitones:p.pitch,playbackRate:p.speed});
  const ctx=new OfflineAudioContext(pitched.numberOfChannels,pitched.length,pitched.sampleRate);
  const source=ctx.createBufferSource();source.buffer=pitched;
  const high=ctx.createBiquadFilter();high.type='highpass';high.frequency.value=80;
  const bass=ctx.createBiquadFilter();bass.type='lowshelf';bass.frequency.value=250;bass.gain.value=p.bass;
  const shape=ctx.createWaveShaper(),curve=new Float32Array(8192);
  const drive=1+p.grit*8;for(let i=0;i<curve.length;i++){const x=2*i/(curve.length-1)-1;curve[i]=Math.tanh(x*drive)/Math.tanh(drive);}
  shape.curve=curve;shape.oversample='2x';
  const low=ctx.createBiquadFilter();low.type='lowpass';low.frequency.value=6500;
  const comp=ctx.createDynamicsCompressor();comp.threshold.value=-18;comp.knee.value=18;comp.ratio.value=3;comp.attack.value=.005;comp.release.value=.12;
  const gain=ctx.createGain();gain.gain.value=.74;
  source.connect(high).connect(bass).connect(shape).connect(low).connect(comp).connect(gain).connect(ctx.destination);
  source.start();const rendered=await ctx.startRendering();
  const samples=rendered.getChannelData(0);let end=samples.length-1;
  while(end>0&&Math.abs(samples[end])<.001)end--;
  end=Math.min(samples.length,end+Math.round(rendered.sampleRate*.08));
  const trimmed=new AudioBuffer({numberOfChannels:rendered.numberOfChannels,length:Math.max(1,end),sampleRate:rendered.sampleRate});
  for(let c=0;c<trimmed.numberOfChannels;c++)trimmed.getChannelData(c).set(rendered.getChannelData(c).subarray(0,end));
  return trimmed;
}
export function wavBlob(buffer){
  const channels=buffer.numberOfChannels, bytes=buffer.length*channels*2;
  const out=new ArrayBuffer(44+bytes),v=new DataView(out);
  const str=(offset,s)=>{for(let i=0;i<s.length;i++)v.setUint8(offset+i,s.charCodeAt(i));};
  str(0,'RIFF');v.setUint32(4,36+bytes,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,buffer.sampleRate,true);v.setUint32(28,buffer.sampleRate*channels*2,true);v.setUint16(32,channels*2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,bytes,true);
  let offset=44;for(let i=0;i<buffer.length;i++)for(let c=0;c<channels;c++){const x=Math.max(-1,Math.min(1,buffer.getChannelData(c)[i]));v.setInt16(offset,x<0?x*32768:x*32767,true);offset+=2;}
  return new Blob([out],{type:'audio/wav'});
}
