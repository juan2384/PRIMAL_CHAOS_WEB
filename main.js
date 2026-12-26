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
  // Nombres reales del GLB (con punto). GLTFLoader quita el punto al cargar, así que se traducen igual.
  const h=n=>m.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(n));
  m.traverse(o=>{if(o.isSkinnedMesh)o.frustumCulled=false;});
  brazos=['L','R'].map(l=>({a:h('UpperArm.'+l),b:h('LowerArm.'+l),c:h('Hand.'+l),lado:l==='L'?-1:1}));
  if(brazos.some(x=>!x.a||!x.b||!x.c)) return aviso('Al modelo le faltan huesos de los brazos.');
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
  const S=br.a.getWorldPosition(V()), a=br.b.position.length(), b=br.c.position.length();
  const dir=objetivo.clone().sub(S), d=THREE.MathUtils.clamp(dir.length(),Math.abs(a-b)+0.01,a+b-0.001);
  dir.normalize();
  const polo=new THREE.Vector3(br.lado,-0.6,0.5).applyAxisAngle(THREE.Object3D.DEFAULT_UP,yaw);
  polo.addScaledVector(dir,-polo.dot(dir)).normalize();
  const x=(a*a-b*b+d*d)/(2*d), codo=S.clone().addScaledVector(dir,x).addScaledVector(polo,Math.sqrt(Math.max(a*a-x*x,0)));
  apuntar(br.a,br.b,codo.clone().sub(S));
  apuntar(br.b,br.c,S.clone().addScaledVector(dir,d).sub(codo));
}

const mandos=[0,1].map(i=>{
  const grip=renderer.xr.getControllerGrip(i), m={grip,fuente:null};
  grip.add(new THREE.Mesh(new THREE.SphereGeometry(0.045,8,6),new THREE.MeshBasicMaterial({color:0xff8833})));
  grip.addEventListener('connected',e=>m.fuente=e.data);
  grip.addEventListener('disconnected',()=>m.fuente=null);
  altura.add(grip); return m;
});

let estado=crearEstado(), calibrar=true, giroListo=true, tAnterior=0, tTablero=0, cuadrosXR=0, cuadros=0, fps=0, tFps=0;
renderer.xr.addEventListener('sessionstart',()=>{calibrar=true; cuadrosXR=0; estado=crearEstado(); rig.position.set(0,0,0); rig.rotation.y=0; altura.position.y=0;});

renderer.xr.addEventListener('sessionend',()=>{rig.position.set(0,0,0); rig.rotation.y=0; altura.position.y=0; camera.position.set(0,1,0); camera.quaternion.identity();});

const cabeza=()=>{rig.updateMatrixWorld(true); return camera.getWorldPosition(V());};

renderer.setAnimationLoop(t=>{
  const dt=Math.min((t-tAnterior)/1000,1/30)||1/72; tAnterior=t;
  cuadros++; if(t-tFps>1000){fps=cuadros; cuadros=0; tFps=t;}
  const porLado=['left','right'].map(l=>mandos.find(m=>m.fuente?.handedness===l));
  const yawCam=new THREE.Euler().setFromQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()),'YXZ').y;

  if(renderer.xr.isPresenting){
    // Altura de gorila: ojos a 1 m del suelo, de pie o sentado. Botón A para recalibrar.
    const der=porLado[1]?.fuente.gamepad;
    // La pose real del visor llega después del primer render: esperar unos cuadros antes de medir.
    if(++cuadrosXR>10&&(calibrar||der?.buttons[4]?.pressed)){altura.position.y+=1-(cabeza().y-rig.position.y); calibrar=false;}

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
    gorila.position.set(c.x+Math.sin(yaw)*0.1,c.y-0.8,c.z+Math.cos(yaw)*0.1);
    gorila.updateMatrixWorld(true);
    gorila.visible=renderer.xr.isPresenting;
    porLado.forEach((m,i)=>{
      if(!m) return;
      const ancla=estado.manos[i].ancla;
      ik(brazos[i],ancla?new THREE.Vector3().fromArray(ancla):m.grip.getWorldPosition(V()),yaw);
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