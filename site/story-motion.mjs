import {gsap} from './assets/gsap.min.mjs';

export const motionTimeline=()=>gsap.timeline({paused:true});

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
