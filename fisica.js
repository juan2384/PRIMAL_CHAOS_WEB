// Locomoción con los brazos, sin dependencias. Vectores: [x,y,z]. Cajas: {min,max}.
const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), mul=(a,s)=>a.map(v=>v*s);
const len=a=>Math.hypot(...a), limitar=(a,m)=>len(a)>m?mul(a,m/len(a)):a;
export const R_MANO=0.09, MAX_AGARRE=15;

export function contacto(c,r,cajas){
  for(const k of cajas){
    const q=c.map((v,i)=>Math.min(Math.max(v,k.min[i]),k.max[i])), d=sub(c,q), l=len(d);
    if(l>r) continue;
    if(l>1e-6){const n=mul(d,1/l);return {n,p:add(q,mul(n,r))};}
    let m=null;
    for(let i=0;i<3;i++) for(const s of [-1,1]){
      const dist=s<0?c[i]-k.min[i]:k.max[i]-c[i]; if(!m||dist<m.dist) m={i,s,dist};
    }
    const n=[0,0,0]; n[m.i]=m.s; return {n,p:add(c,mul(n,m.dist+r))};
  }
  return null;
}

export function crearEstado(){return {pos:[0,0,0],vel:[0,0,0],manos:[{},{}],agarre:0,libre:0};}

export function paso(e,manos,cabeza,cajas,dt){
  let suma=[0,0,0], n=0, agarrando=false; const eventos=[];
  manos.forEach((m,i)=>{
    const s=e.manos[i]; if(!m.grip) s.bloqueada=false;
    if(s.ancla){
      const fuera=sub(m.p,s.ancla).reduce((t,v,j)=>t+v*s.n[j],0);
      const agarrada=m.grip&&!s.bloqueada;
      if(agarrada? len(sub(m.p,s.ancla))>0.6 : fuera>0.03) s.ancla=null;
    }
    if(!s.ancla){
      const c=contacto(m.p,R_MANO,cajas);
      if(c){s.ancla=c.p;s.n=c.n;eventos.push({mano:i,fuerza:0.3});}
    }
    if(s.ancla){suma=add(suma,sub(s.ancla,m.p));n++; if(m.grip&&!s.bloqueada) agarrando=true;}
  });
  if(agarrando){
    e.agarre+=dt; e.libre=0;
    if(e.agarre>=MAX_AGARRE) e.manos.forEach((s,i)=>{s.bloqueada=true;s.ancla=null;eventos.push({mano:i,fuerza:1});});
  } else if((e.libre+=dt)>=1.5) e.agarre=0;

  if(n) e.vel=limitar(mul(suma,1.15/n/dt), agarrando?0.9:7);
  else e.vel=limitar([e.vel[0]*0.995,e.vel[1]-9.8*dt,e.vel[2]*0.995],12);
  let mov=mul(e.vel,dt);
  for(const [dy,r] of [[0,0.18],[-0.65,0.2]]){
    const c=add(add(cabeza,mov),[0,dy,0]), k=contacto(c,r,cajas);
    if(k){
      mov=add(mov,sub(k.p,c));
      const v=e.vel.reduce((t,x,j)=>t+x*k.n[j],0);
      if(v<0) e.vel=sub(e.vel,mul(k.n,v));
      if(!n&&k.n[1]>0.7) e.vel=[e.vel[0]*0.85,e.vel[1],e.vel[2]*0.85];
    }
  }
  e.pos=add(e.pos,mov);
  return {mov,eventos};
}