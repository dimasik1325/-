export class AudioEngine {
  constructor(){this.volume=.6;this.ctx=null;this.muted=false;}
  init(){try{this.ctx??=new(window.AudioContext||window.webkitAudioContext)();this.ctx.resume();}catch{}}
  tone(freq,duration=.1,type='sine',gain=.15,end=0){if(!this.ctx||this.muted)return;const t=this.ctx.currentTime,o=this.ctx.createOscillator(),g=this.ctx.createGain();o.type=type;o.frequency.setValueAtTime(freq,t);if(end)o.frequency.exponentialRampToValueAtTime(end,t+duration);g.gain.setValueAtTime(Math.max(.0001,gain*this.volume),t);g.gain.exponentialRampToValueAtTime(.0001,t+duration);o.connect(g).connect(this.ctx.destination);o.start(t);o.stop(t+duration);}
  shot(index=0,distant=false){if(!this.ctx||this.muted)return;const t=this.ctx.currentTime,len=.15,samples=this.ctx.sampleRate*len,buffer=this.ctx.createBuffer(1,samples,this.ctx.sampleRate),data=buffer.getChannelData(0);for(let i=0;i<samples;i++)data[i]=(Math.random()*2-1)*Math.pow(1-i/samples,3);const n=this.ctx.createBufferSource();n.buffer=buffer;const f=this.ctx.createBiquadFilter();f.type='lowpass';f.frequency.value=distant?850:index===2?1800:3000;const g=this.ctx.createGain();g.gain.setValueAtTime(this.volume*(distant?.12:.32),t);g.gain.exponentialRampToValueAtTime(.001,t+len);n.connect(f).connect(g).connect(this.ctx.destination);n.start();this.tone(index===0?110:150,.12,'triangle',distant?.08:.22,40);}
  hit(head=false){this.tone(head?1200:800,.07,'sine',.08,head?1700:500);}
  reload(){this.tone(350,.05,'square',.035,180);}
  step(){this.tone(80,.035,'triangle',.04,45);}
  win(){this.tone(440,.2,'triangle',.12);setTimeout(()=>this.tone(660,.3,'triangle',.12),140);}
}
