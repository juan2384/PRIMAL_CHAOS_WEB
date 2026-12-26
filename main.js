import * as THREE from 'three';
import {VRButton} from 'three/addons/webxr/VRButton.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {crearEstado,paso,MAX_AGARRE} from './fisica.js';

const V=()=>new THREE.Vector3(), aviso=t=>document.getElementById('estado').textContent=t;
addEventListener('error',e=>aviso('Error: '+e.message));

const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
renderer.setSize(innerWidth,innerHeight);
renderer.xr.enabled=true;
renderer.xr.setFoveation(1);
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene=new THREE.Scene();
scene.background=new THREE.Color(0x07080d);
scene.fog=new THREE.Fog(0x07080d,6,24);
scene.add(new THREE.HemisphereLight(0x8899cc,0x221a14,1.6));
const luna=new THREE.DirectionalLight(0xaab4ff,1.2); luna.position.set(3,8,2); scene.add(luna);

const camera=new THREE.PerspectiveCamera(75,innerWidth/innerHeight,0.05,60);
const rig=new THREE.Group(), altura=new THREE.Group();
scene.add(rig); rig.add(altura); altura.add(camera); camera.position.y=1;

// Sala de prueba: cada caja se dibuja y colisiona.
const cajas=[];
function caja(x,y,z,w,h,d,color){
  const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshLambertMaterial({color}));
  m.position.set(x,y,z); scene.add(m);
  cajas.push({min:[x-w/2,y-h/2,z-d/2],max:[x+w/2,y+h/2,z+d/2]});
}
caja(0,-0.25,0,16,0.5,16,0x2b3326);
for(const s of [-1,1]){caja(s*8,2,0,0.4,4,16,0x3a3440); caja(0,2,s*8,16,4,0.4,0x34303c);}
caja(-3,0.3,-3,1.6,0.6,1.6,0x5a4632); caja(-4.5,0.7,-4.5,1.6,1.4,1.6,0x4e3c2c);
caja(3,1.5,-4,0.6,3,0.6,0x4a3a28); caja(4,0.5,1,2,1,2,0x3d4650);

// Tablero de diagnóstico.
const lienzo=document.createElement('canvas'); lienzo.width=512; lienzo.height=256;
const g=lienzo.getContext('2d'), tex=new THREE.CanvasTexture(lienzo); tex.colorSpace=THREE.SRGBColorSpace;
const tablero=new THREE.Mesh(new THREE.PlaneGeometry(1.6,0.8),new THREE.MeshBasicMaterial({map:tex,fog:false}));
tablero.position.set(0,1.1,-2.5); scene.add(tablero);
function escribir(lineas){
  g.fillStyle='#111'; g.fillRect(0,0,512,256); g.fillStyle='#9f9'; g.font='26px monospace';
  lineas.forEach((t,i)=>g.fillText(t,16,40+i*36)); tex.needsUpdate=true;
}

// Gorila propio (con IK) y otro quieto para poder verlo.
let gorila, brazos;
const cargar=f=>new GLTFLoader().load('./PrimalChaos_Gorila_v4.glb',r=>f(r.scene),undefined,()=>aviso('No se pudo cargar el gorila (GLB).'));
cargar(m=>{
  // Se conservan los nombres reales de los huesos del GLB.
  const h=n=>m.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(n));
  m.traverse(o=>{if(o.isSkinnedMesh)o.frustumCulled=false;});
  brazos=['L','R'].map(l=>{
    const s=h('Shoulder.'+l);
    return {s,sRest:s?.quaternion.clone(),d:[h('Index1.'+l),h('Middle1.'+l)],t:h('Thumb1.'+l),a:h('UpperArm.'+l),b:h('LowerArm.'+l),c:h('Hand.'+l),lado:l==='L'?-1:1};
  });
  if(brazos.some(x=>!x.s||!x.a||!x.b||!x.c||!x.t||!x.d[0]||!x.d[1])||!h('Head')) return aviso('Al modelo le faltan huesos necesarios.');
  h('Head').scale.setScalar(0.001);
  gorila=m; scene.add(m); aviso('Modelo cargado. Pulsa ENTER VR.');
});
cargar(m=>{m.position.set(2,0,-2.5); m.rotation.y=-0.6; scene.add(m);});

function apuntar(hueso,hijo,dir){
  const q=hueso.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
  hueso.quaternion.setFromUnitVectors(hijo.position.clone().normalize(),dir.clone().normalize().applyQuaternion(q));
  hueso.updateMatrixWorld(true);
}
function ik(br,objetivo,yaw){
  // Recupera la pose base del hombro. No escala el brazo: evita ensanchar el modelo.
  br.s.quaternion.copy(br.sRest);
  br.s.updateMatrixWorld(true);

  const largo=br.b.position.length()+br.c.position.length();
  const hombro=br.s.getWorldPosition(V());
  const distancia=objetivo.distanceTo(hombro);
  const seguimiento=THREE.MathUtils.clamp((distancia-largo*0.72)/(largo*0.45),0,0.55);
  if(seguimiento>0){
    const inv=br.s.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    const hacia=objetivo.clone().sub(hombro).normalize().applyQuaternion(inv);
    const baseBrazo=br.a.position.clone().applyQuaternion(br.sRest).normalize();
    const delta=new THREE.Quaternion().setFromUnitVectors(baseBrazo,hacia);
    const qObjetivo=delta.multiply(br.sRest);
    // Mezcla limitada para que el hombro acompañe sin girar bruscamente.
    br.s.quaternion.copy(br.sRest).slerp(qObjetivo,seguimiento);
    br.s.updateMatrixWorld(true);
  }

  const S=br.a.getWorldPosition(V());
  const a=br.b.position.length(), b=br.c.position.length();
  const dir=objetivo.clone().sub(S);
  const distanciaObjetivo=dir.length();
  const d=THREE.MathUtils.clamp(distanciaObjetivo,Math.abs(a-b)+0.01,a+b-0.001);
  dir.normalize();
  const polo=new THREE.Vector3(br.lado,-0.6,0.5).applyAxisAngle(THREE.Object3D.DEFAULT_UP,yaw);
  polo.addScaledVector(dir,-polo.dot(dir));
  if(polo.lengthSq()<1e-8) polo.set(br.lado,0,0);
  polo.normalize();
  const x=(a*a-b*b+d*d)/(2*d);
  const codo=S.clone().addScaledVector(dir,x).addScaledVector(polo,Math.sqrt(Math.max(a*a-x*x,0)));
  apuntar(br.a,br.b,codo.clone().sub(S));
  apuntar(br.b,br.c,S.clone().addScaledVector(dir,d).sub(codo));
}

// Orienta la mano con el mando. En gripSpace los dedos apuntan a -Y y el pulgar a -Z.
const base=(dedos,pulgar)=>new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(dedos,pulgar,new THREE.Vector3().crossVectors(dedos,pulgar)));
function orientarMano(br,qMando){
  const dedos=br.d[0].position.clone().add(br.d[1].position).normalize();
  const pulgar=br.t.position.clone(); pulgar.addScaledVector(dedos,-pulgar.dot(dedos)).normalize();
  const mundo=base(new THREE.Vector3(0,-1,0).applyQuaternion(qMando),new THREE.Vector3(0,0,-1).applyQuaternion(qMando))
    .multiply(base(dedos,pulgar).invert());
  br.c.quaternion.copy(br.c.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(mundo));
  br.c.updateMatrixWorld(true);
}

const mandos=[0,1].map(i=>{
  const grip=renderer.xr.getControllerGrip(i), m={grip,fuente:null};
  grip.add(new THREE.Mesh(new THREE.SphereGeometry(0.045,8,6),new THREE.MeshBasicMaterial({color:0xff8833})));
  grip.addEventListener('connected',e=>m.fuente=e.data);
  grip.addEventListener('disconnected',()=>m.fuente=null);
  altura.add(grip); return m;
});

let estado=crearEstado(), calibrar=true, giroListo=true, botonAAnterior=false, tAnterior=0, tTablero=0, cuadrosXR=0, cuadros=0, fps=0, tFps=0;
renderer.xr.addEventListener('sessionstart',()=>{calibrar=true; botonAAnterior=false; cuadrosXR=0; tAnterior=0; estado=crearEstado(); rig.position.set(0,0,0); rig.rotation.y=0; altura.position.y=0;});

renderer.xr.addEventListener('sessionend',()=>{rig.position.set(0,0,0); rig.rotation.y=0; altura.position.y=0; camera.position.set(0,1,0); camera.quaternion.identity();});

const cabeza=()=>{rig.updateMatrixWorld(true); return camera.getWorldPosition(V());};

renderer.setAnimationLoop(t=>{
  const dt=Math.min((t-tAnterior)/1000,1/30)||1/72; tAnterior=t;
  cuadros++; if(t-tFps>1000){fps=cuadros; cuadros=0; tFps=t;}
  const porLado=['left','right'].map(l=>mandos.find(m=>m.fuente?.handedness===l));

  if(renderer.xr.isPresenting){
    // Altura objetivo de ojos: 0,85 m. El botón A recalibra una sola vez por pulsación.
    const der=porLado[1]?.fuente.gamepad;
    const botonA=!!der?.buttons[4]?.pressed;
    const recalibrar=botonA&&!botonAAnterior;
    botonAAnterior=botonA;
    if(++cuadrosXR>10&&(calibrar||recalibrar)){
      altura.position.y+=0.85-(cabeza().y-rig.position.y);
      calibrar=false;
      estado.manos=[{},{}];
      estado.vel=[0,0,0];
    }

    const x=der?.axes[2]??0;
    if(Math.abs(x)>0.7&&giroListo){
      const antes=cabeza(); rig.rotation.y-=Math.sign(x)*Math.PI/4;
      rig.position.add(antes.sub(cabeza())); estado.manos=[{},{}]; giroListo=false;
    } else if(Math.abs(x)<0.3) giroListo=true;

    if(porLado[0]&&porLado[1]&&!calibrar){
      const c=cabeza();
      estado.pos=rig.position.toArray();
      const manos=porLado.map(m=>({p:m.grip.getWorldPosition(V()).toArray(),grip:!!m.fuente.gamepad?.buttons[1]?.pressed}));
      const r=paso(estado,manos,c.toArray(),cajas,dt);
      rig.position.fromArray(estado.pos);
      r.eventos.forEach(e=>porLado[e.mano].fuente.gamepad?.hapticActuators?.[0]?.pulse(e.fuerza,60));
      if(rig.position.y<-4){estado=crearEstado(); rig.position.set(0,0,0); calibrar=true;}
    }
  }

  const c=cabeza();
  if(gorila){
    const yaw=new THREE.Euler().setFromQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()),'YXZ').y;
    gorila.rotation.y=yaw+Math.PI;
    // Separación conservadora para que el torso no invada la cámara.
    gorila.position.set(c.x+Math.sin(yaw)*0.18,c.y-0.86,c.z+Math.cos(yaw)*0.18);
    gorila.updateMatrixWorld(true);
    gorila.visible=renderer.xr.isPresenting;
    porLado.forEach((m,i)=>{
      if(!m) return;
      const ancla=estado.manos[i].ancla;
      const q=m.grip.getWorldQuaternion(new THREE.Quaternion());
      const palma=ancla?new THREE.Vector3().fromArray(ancla):m.grip.getWorldPosition(V());
      // La muñeca queda 6 cm detrás de la palma.
      ik(brazos[i],palma.addScaledVector(new THREE.Vector3(0,-1,0).applyQuaternion(q),-0.06),yaw);
      orientarMano(brazos[i],q);
    });
  }

  if(t-tTablero>200){
    tTablero=t;
    const info=(m,n)=>n+': '+(m?'OK grip '+(m.fuente.gamepad?.buttons[1]?.pressed?'SÍ':'no'):'no detectado');
    escribir(['PRIMAL CHAOS - PRUEBA VR',info(porLado[0],'Mando izq'),info(porLado[1],'Mando der'),
      'Agarre: '+estado.agarre.toFixed(1)+' / '+MAX_AGARRE+' s','FPS: '+fps,'Brazos: '+(brazos?'OK':'cargando')+'  A: altura']);
  }
  renderer.render(scene,camera);
});
addEventListener('resize',()=>{if(renderer.xr.isPresenting)return; camera.aspect=innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth,innerHeight);});
