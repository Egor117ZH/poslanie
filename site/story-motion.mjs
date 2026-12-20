import {gsap} from './assets/gsap.min.mjs';

export const motionTimeline=()=>gsap.timeline({paused:true});

const detailMotion={
  calm:{opacity:.65,duration:.48,ease:'sine.out'},
  paper:{opacity:.37,y:12,duration:.64,ease:'power2.out'},
  cards:{opacity:.5,y:8,duration:.43,stagger:.045,ease:'power2.out'},
  box:{opacity:.30,y:20,scale:.94,rotation:-2,duration:.61,ease:'back.out(1.25)'},
  ornament:{opacity:.35,y:11,rotation:2,duration:.55,ease:'sine.out'},
  award:{opacity:.34,y:-9,scale:1.04,duration:.60,ease:'power3.out'},
  key:{opacity:.32,scale:.94,duration:.54,ease:'back.out(1.4)'},
  thaw:{opacity:.46,y:7,duration:.56,stagger:.10,ease:'sine.out'},
  finale:{opacity:.38,y:11,duration:.70,stagger:.10,ease:'sine.out'},
};

export function revealDetail(timeline,target,style,at=0) {
  return timeline.from(target,{
    ...detailMotion[style],clearProps:'transform,opacity',immediateRender:at===0,
  },at);
}

export function openEnvelope(timeline,envelope,at=0) {
  const flap=envelope.querySelector('.story-envelope-flap');
  const seal=envelope.querySelector('.story-envelope-seal');
  const letter=envelope.querySelector('.story-envelope-letter');
  const light=envelope.querySelector('.story-envelope-light');
  return timeline
    .to(seal,{scale:1.13,rotation:-9,duration:.13,ease:'sine.out'},at)
    .to(seal,{opacity:0,scale:.82,duration:.19,ease:'power2.in'},at+.13)
    .to(flap,{rotationX:-172,duration:.49,ease:'power3.inOut'},at+.10)
    .set(flap,{zIndex:1},at+.35)
    .to(letter,{yPercent:-56,rotation:-3,duration:.53,ease:'power3.out'},at+.34)
    .fromTo(light,{opacity:0,scale:.7},{opacity:.8,scale:1,duration:.27,ease:'sine.out',immediateRender:false},at+.36)
    .to(light,{opacity:0,duration:.24,ease:'sine.in'},at+.63);
}

const coverMotion={
  poster:{scale:1.027,duration:.32,ease:'sine.inOut'},
  door:{rotationY:-12,transformOrigin:'left center',scale:1.025,duration:.42,ease:'power2.inOut'},
  box:{y:-9,scale:1.04,duration:.36,ease:'back.out(1.25)'},
  window:{scale:1.048,y:-3,duration:.38,ease:'sine.inOut'},
  capsule:{rotation:-2,scale:1.044,duration:.39,ease:'power2.inOut'},
};

export function openCover(timeline,art,style) {
  return timeline.to(art,coverMotion[style],0);
}

export function revealPhoto(timeline,photo,direction=0,at=0) {
  return timeline.fromTo(photo,{opacity:.20,x:direction*9,y:direction?0:9,scale:1.045},{
    opacity:1,x:0,y:0,scale:1,duration:.68,ease:'power2.out',
    clearProps:'opacity,transform',immediateRender:at===0,
  },at);
}

export function transitionScene(timeline,{outgoing,incoming,light,offset=0},at=0) {
  timeline
    .to(outgoing,{opacity:0,duration:.38,ease:'sine.inOut'},at)
    .fromTo(incoming,{opacity:0,x:offset,y:offset?0:6},{
      opacity:1,x:0,y:0,duration:.48,ease:'power2.out',
      clearProps:'opacity,transform',immediateRender:at===0,
    },at)
    .fromTo(light,{opacity:0,xPercent:-18},{
      opacity:.41,xPercent:0,duration:.16,ease:'sine.out',immediateRender:at===0,
    },at)
    .to(light,{opacity:0,xPercent:14,duration:.32,ease:'sine.in'},at+.16);
  return timeline;
}
