(() => {
'use strict';
const THREE=window.THREE, canvas=document.getElementById('world');
if(!THREE){document.querySelector('.loading p').textContent='No se pudo cargar Three.js';return;}
window.addEventListener('error',()=>{const loader=document.getElementById('loading');if(loader){const p=loader.querySelector('p');if(p)p.textContent='No se pudo iniciar el mundo 3D. Recarga la página.';}});

const J=window.Jardin,{clamp,smooth,col,Scatter}=J;
const V3=THREE.Vector3;
// Opciones de la URL: ?calidad=alta|media|baja  ·  ?hora=17.5 (congela el reloj)
const params=new URLSearchParams(location.search);
const PRESETS={alta:{scale:1,detail:1,shadow:2048,ao:true,dof:true,rays:true},media:{scale:.85,detail:.8,shadow:1024,ao:true,dof:false,rays:true},baja:{scale:.7,detail:.6,shadow:1024,ao:false,dof:false,rays:false}};
const coarse=matchMedia('(pointer: coarse)').matches;
const forced=PRESETS[params.get('calidad')]?params.get('calidad'):null;
let level=forced||(coarse?'media':'alta');

const scene=new THREE.Scene();scene.fog=new THREE.FogExp2(0x8b6276,.0037);
const camera=new THREE.PerspectiveCamera(74,innerWidth/innerHeight,.08,950);camera.position.set(0,2.05,12);
const renderer=new THREE.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance',alpha:false});
renderer.outputEncoding=THREE.sRGBEncoding;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=true;
renderer.info.autoReset=false;
// El postprocesado necesita WebGL2; en equipos antiguos se dibuja directamente.
const usePost=renderer.capabilities.isWebGL2;
renderer.toneMapping=usePost?THREE.NoToneMapping:THREE.ACESFilmicToneMapping;
const post=usePost?J.Post(renderer,camera):null;
J.setAnisotropy(renderer.capabilities.getMaxAnisotropy());
scene.background=new THREE.Color(0x8b657b);

// Iluminación: sol/luna con sombras suaves + luz ambiental del cielo y rebote del suelo.
const hemi=new THREE.HemisphereLight(0xffd9e5,0x26321e,1.0);scene.add(hemi);
const sun=new THREE.DirectionalLight(0xffc5a5,2.2);sun.position.set(-45,65,25);scene.add(sun);scene.add(sun.target);
sun.castShadow=true;{const s=sun.shadow;s.camera.left=s.camera.bottom=-24;s.camera.right=s.camera.top=24;s.camera.near=1;s.camera.far=130;s.bias=-.0006;s.normalBias=.035;s.radius=2.5;s.mapSize.set(2048,2048);}
const bounce=new THREE.DirectionalLight(0xffb98a,.3);scene.add(bounce);scene.add(bounce.target);

const rand=(()=>{let s=73921;return()=>((s=(s*16807)%2147483647)-1)/2147483646})();
const TAU=Math.PI*2;

/* ---------- Terreno ---------- */
const WATER_Y=-.42;
const riverX=z=>{const i=(z+105)/2.35;return 17+Math.sin(i*.105)*12+Math.sin(i*.31)*3;};
// Sendero de tierra que serpentea desde el punto de partida.
const pathX=z=>Math.sin((z-12)*.055)*5.5+Math.sin((z-12)*.021)*-4;
const riverDist=(x,z)=>Math.abs(x-riverX(z))*.9;
function baseY(x,z){return .55*Math.sin(x*.075)*Math.cos(z*.061)+.28*Math.sin(z*.13+x*.04)+.13*Math.cos(x*.21-z*.12);}
function terrainY(x,z){
  let y=baseY(x,z)+(J.vnoise(x*.45+300,z*.45+300,4096,4096)-.5)*.16+(J.vnoise(x*1.4+600,z*1.4+600,4096,4096)-.5)*.045;
  const d=riverDist(x,z);
  if(d<11){
    const bank=Math.max(y,WATER_Y+.3);y=bank+(y-bank)*smooth(6,11,d);
    y+=(WATER_Y-.75-y)*smooth(5.6,2.4,d);
  }
  return y-.035*smooth(1.6,.4,Math.abs(x-pathX(z)));
}

const textures={soil:J.soilTextures(),turf:J.turfTextures(),bark:J.barkTextures(),rock:J.rockTextures()};
const size=260,div=260;
{
  const positions=[],colors=[],mixes=[],uvs=[],indices=[];
  for(let iz=0;iz<=div;iz++)for(let ix=0;ix<=div;ix++){
    const x=(ix/div-.5)*size,z=(iz/div-.5)*size,y=terrainY(x,z);positions.push(x,y,z);uvs.push(x/4.2,z/4.2);
    const n=J.vnoise(x*.09+40,z*.09+40,4096,4096),n2=J.vnoise(x*.31+90,z*.31+90,4096,4096);
    const pd=Math.abs(x-pathX(z))+(n2-.5)*1.1,d=riverDist(x,z);
    const path=smooth(1.5,.6,pd),wet=smooth(WATER_Y+.28,WATER_Y-.05,y);
    const soil=clamp(path+smooth(.62,.8,n*.6+n2*.4)*.85+smooth(7,5,d)*.8,0,1);
    const tone=col('#b5ba9c').lerp(col('#fffbe6'),clamp(n*1.5-.25+(n2-.5)*.4,0,1));
    if(path>0)tone.lerp(col('#fff3df'),path*.8);
    // Oclusión ambiental horneada en las hondonadas y barro oscuro junto al agua.
    tone.multiplyScalar(clamp(1+(y-baseY(x,z))*.35,.7,1.08)*(1-wet*.55));
    colors.push(tone.r,tone.g,tone.b);mixes.push(soil);
    if(ix<div&&iz<div){const a=iz*(div+1)+ix,b=a+1,d2=a+div+1,e=d2+1;indices.push(a,d2,b,b,d2,e)}
  }
  const tg=new THREE.BufferGeometry();
  tg.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));tg.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  tg.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));tg.setAttribute('aSoil',new THREE.Float32BufferAttribute(mixes,1));
  tg.setIndex(indices);tg.computeVertexNormals();
  const gm=new THREE.MeshStandardMaterial({vertexColors:true,map:textures.turf.map,normalMap:textures.turf.normalMap,roughness:.93,envMapIntensity:.35});
  gm.onBeforeCompile=sh=>{
    sh.uniforms.tSoil={value:textures.soil.map};sh.uniforms.tSoilN={value:textures.soil.normalMap};
    sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nattribute float aSoil; varying float vSoil;').replace('#include <begin_vertex>','#include <begin_vertex>\nvSoil=aSoil;');
    sh.fragmentShader=sh.fragmentShader
      .replace('#include <common>','#include <common>\nuniform sampler2D tSoil, tSoilN; varying float vSoil; float soilMix; float wetness;')
      .replace('#include <map_fragment>',`
        vec4 turfC=texture2D(map,vUv), soilC=texture2D(tSoil,vUv*1.13);
        float macro=texture2D(map,vUv*0.137+0.31).g;
        soilMix=clamp((vSoil-0.5)*1.9+0.5+(turfC.g-soilC.r)*0.9*step(0.02,vSoil),0.0,1.0);
        diffuseColor*=mapTexelToLinear(mix(turfC,soilC,soilMix))*(0.72+macro*1.3);`)
      .replace('#include <normal_fragment_maps>',`
        vec3 mapN=mix(texture2D(normalMap,vUv).xyz, texture2D(tSoilN,vUv*1.13).xyz, soilMix)*2.0-1.0;
        normal=perturbNormal2Arb(-vViewPosition,normal,mapN,faceDirection);`)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=roughness-soilMix*0.14*soilC.r;');
  };
  const ground=new THREE.Mesh(tg,gm);ground.receiveShadow=true;ground.layers.enable(1);scene.add(ground);
}

/* ---------- Cielo ---------- */
const skyUniforms={uTop:{value:new THREE.Color()},uHorizon:{value:new THREE.Color()},uSunDir:{value:new V3(0,1,0)},uSunColor:{value:new THREE.Color()},uNight:{value:0},uTime:{value:0},uDisc:{value:1}};
const skyMat=new THREE.ShaderMaterial({uniforms:skyUniforms,side:THREE.BackSide,depthWrite:false,fog:false,
  vertexShader:`varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.0); gl_Position=p; }`,
  fragmentShader:`
  uniform vec3 uTop,uHorizon,uSunDir,uSunColor; uniform float uNight,uTime,uDisc; varying vec3 vDir;
  float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<5;i++){ s+=a*n(p); p*=2.03; a*=0.5; } return s; }
  void main(){
    vec3 d=normalize(vDir); float y=max(d.y,0.0);
    vec3 c=mix(uHorizon,uTop,pow(y,0.5));
    float s=max(dot(d,uSunDir),0.0);
    c+=uSunColor*(pow(s,6.0)*0.28*(1.0-y*0.7)+pow(s,60.0)*0.45)*(1.0-uNight*0.75);
    c+=uSunColor*smoothstep(0.99935,0.99965,dot(d,uSunDir))*mix(9.0,2.2,uNight)*uDisc;
    // Nubes altas estiradas por el viento, iluminadas por el sol.
    vec2 q=d.xz/(d.y+0.18);
    float cl=fbm(q*vec2(1.1,2.6)+vec2(uTime*0.012,fbm(q*2.0)*1.4));
    float cover=smoothstep(0.48,0.82,cl)*smoothstep(0.02,0.2,d.y)*(1.0-smoothstep(0.55,0.95,d.y));
    vec3 lit=mix(uHorizon*1.15+uSunColor*(0.18+pow(s,4.0)*0.9),uTop*1.6+vec3(0.02,0.02,0.035),uNight);
    c=mix(c,lit,cover*0.62);
    // Vía láctea tenue.
    float band=exp(-pow(dot(d,normalize(vec3(0.5,0.35,0.8))),2.0)*22.0);
    c+=vec3(0.05,0.045,0.09)*band*fbm(q*5.0)*uNight;
    gl_FragColor=vec4(c,1.0);
    #include <tonemapping_fragment>
    #include <encodings_fragment>
  }`});
const sky=new THREE.Mesh(new THREE.SphereGeometry(400,32,20),skyMat);sky.renderOrder=-10;sky.frustumCulled=false;sky.layers.enable(1);scene.add(sky);

// Reflejos del entorno (PBR): se regeneran cuando el cielo cambia.
const pmrem=new THREE.PMREMGenerator(renderer),envScene=new THREE.Scene();
envScene.add(new THREE.Mesh(sky.geometry,skyMat));
const envFloor=new THREE.Mesh(new THREE.SphereGeometry(300,24,12,0,TAU,Math.PI*.53,Math.PI*.47),new THREE.MeshBasicMaterial({color:0x2a3318,side:THREE.BackSide}));envScene.add(envFloor);
let envRT=null,envKey=new THREE.Color(-1,-1,-1),envAt=-10;
function updateEnvironment(t){
  const h=skyUniforms.uHorizon.value,diff=Math.abs(h.r-envKey.r)+Math.abs(h.g-envKey.g)+Math.abs(h.b-envKey.b);
  if(envRT&&(t-envAt<4||diff<.07))return;
  envKey.copy(h);envAt=t;skyUniforms.uDisc.value=0;
  const next=pmrem.fromScene(envScene,.02,1,500);skyUniforms.uDisc.value=1;
  scene.environment=next.texture;if(envRT)envRT.dispose();envRT=next;
}

/* ---------- Río ---------- */
const reflectRT=new THREE.WebGLRenderTarget(640,360,{type:usePost?THREE.HalfFloatType:THREE.UnsignedByteType});
const reflectCam=new THREE.PerspectiveCamera();reflectCam.layers.set(1);
const reflectMatrix=new THREE.Matrix4();
function river(){
  const v=[],depth=[],ix=[],N=260,M=12;
  for(let i=0;i<=N;i++){const z=-125+i/N*250,cx=riverX(z);
    for(let j=0;j<=M;j++){const x=cx+(j/M-.5)*13;v.push(x,WATER_Y,z);depth.push(WATER_Y-terrainY(x,z));
      if(i<N&&j<M){const a=i*(M+1)+j,b=a+1,d=a+M+1,e=d+1;ix.push(a,d,b,b,d,e)}}}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(v,3));g.setAttribute('aDepth',new THREE.Float32BufferAttribute(depth,1));g.setIndex(ix);
  const m=new THREE.Mesh(g,new THREE.ShaderMaterial({transparent:true,fog:false,
    uniforms:{uTime:{value:0},uOpacity:{value:.84},tReflect:{value:reflectRT.texture},uMatrix:{value:reflectMatrix},uSunDir:skyUniforms.uSunDir,uSunColor:skyUniforms.uSunColor,uNight:skyUniforms.uNight,uFog:{value:scene.fog.color}},
    vertexShader:`attribute float aDepth; varying float vDepth; varying vec3 vW; uniform mat4 uMatrix; varying vec4 vRef;
      void main(){ vDepth=aDepth; vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; vRef=uMatrix*w; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader:`
    uniform float uTime,uOpacity,uNight; uniform sampler2D tReflect; uniform vec3 uSunDir,uSunColor,uFog; varying float vDepth; varying vec3 vW; varying vec4 vRef;
    float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
    float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
    float wave(vec2 p){ float t=uTime; return n(p*0.9+vec2(t*0.16,t*0.55))*0.55+n(p*2.1-vec2(t*0.35,-t*0.8))*0.3+n(p*5.3+vec2(t*0.9,t*0.6))*0.12; }
    void main(){
      if(vDepth<-0.04) discard;
      float e=0.09; float a=wave(vW.xz), bx=wave(vW.xz+vec2(e,0)), bz=wave(vW.xz+vec2(0,e));
      vec3 V=cameraPosition-vW; float dist=length(V); V/=dist;
      vec3 N=normalize(vec3((a-bx)*1.3/(1.0+dist*0.03),1.0,(a-bz)*1.3/(1.0+dist*0.03)));
      float fres=0.04+0.96*pow(1.0-max(dot(N,V),0.0),4.0);
      vec3 refl=texture2D(tReflect,vRef.xy/vRef.w+N.xz*0.045).rgb;
      vec3 deep=mix(vec3(0.028,0.062,0.05),vec3(0.008,0.015,0.032),uNight);
      vec3 shallow=mix(vec3(0.11,0.14,0.07),vec3(0.018,0.03,0.05),uNight);
      float k=smoothstep(0.02,0.6,vDepth);
      vec3 c=mix(mix(shallow,deep,k),refl,clamp(fres*1.2+0.08,0.0,1.0));
      vec3 H=normalize(V+uSunDir);
      c+=uSunColor*pow(max(dot(N,H),0.0),260.0)*5.0*(1.0-uNight*0.8);
      float foam=smoothstep(0.06,0.0,vDepth)*smoothstep(0.55,0.85,n(vW.xz*7.0+uTime*0.4));
      c=mix(c,vec3(0.55,0.55,0.52)*(1.0-uNight*0.75),foam*0.2);
      c=mix(c,uFog,1.0-exp(-pow(dist*0.0037,2.0)));
      gl_FragColor=vec4(c,clamp((uOpacity+fres*0.4)*smoothstep(-0.02,0.3,vDepth)+foam*0.1,0.0,1.0));
      #include <tonemapping_fragment>
      #include <encodings_fragment>
    }`}));
  scene.add(m);return m;
}
const water=river();
function renderReflection(){
  // Sin río cerca no hace falta calcular su reflejo.
  if(Math.abs(camera.position.x-riverX(camera.position.z))>55)return;
  reflectCam.fov=camera.fov;reflectCam.aspect=camera.aspect;reflectCam.near=camera.near;reflectCam.far=camera.far;
  reflectCam.position.set(camera.position.x,2*WATER_Y-camera.position.y,camera.position.z);
  reflectCam.rotation.order='YXZ';reflectCam.rotation.set(-camera.rotation.x,camera.rotation.y,0);
  reflectCam.updateProjectionMatrix();reflectCam.updateMatrixWorld();
  reflectMatrix.set(.5,0,0,.5, 0,.5,0,.5, 0,0,.5,.5, 0,0,0,1).multiply(reflectCam.projectionMatrix).multiply(reflectCam.matrixWorldInverse);
  water.visible=false;
  renderer.setRenderTarget(reflectRT);renderer.render(scene,reflectCam);renderer.setRenderTarget(null);
  water.visible=true;
}

/* ---------- Flores y vegetación (instancing + LOD) ---------- */
const windUniforms={time:J.uniforms.uWindTime,strength:J.uniforms.uWindStrength};
const atlas=J.floraAtlas();
const plantMaterial=(o={})=>J.windify(new THREE.MeshStandardMaterial({vertexColors:true,map:o.plain?null:atlas.map,normalMap:o.plain?null:atlas.normalMap,
  roughnessMap:o.plain?null:atlas.roughnessMap,normalScale:new THREE.Vector2(.8,.8),roughness:o.plain?.8:1,metalness:0,side:THREE.DoubleSide,envMapIntensity:.45}),o.wind);
const flowerWind={bend:.38,push:.3,flutter:.02,trans:.5};
const flowerMat=plantMaterial({wind:flowerWind}),flowerDepth=J.depthMaterial(flowerWind);
const leafyWind={bend:.3,push:.22,flutter:.016,trans:.55};
const leafyMat=plantMaterial({wind:leafyWind}),leafyDepth=J.depthMaterial(leafyWind);
const grassWind={bend:.9,push:.42,flutter:.012,trans:.6};
const grassMat=plantMaterial({plain:true,wind:grassWind});

const onPath=(x,z,m=0)=>Math.abs(x-pathX(z))<1.15+m;
const inRiver=(x,z,m=0)=>riverDist(x,z)<5.6+m;

const flowerFields=[];
for(let s=0;s<J.SPECIES_COUNT;s++){
  const near=J.flowerGeometry(s,0),mid=J.flowerGeometry(s,1),far=J.flowerGeometry(s,2);
  flowerFields.push(new Scatter(scene,[
    {dist:9,max:130,parts:[{geo:near,mat:flowerMat,depth:flowerDepth,cast:true}]},
    {dist:25,max:420,parts:[{geo:mid,mat:flowerMat,depth:flowerDepth,cast:false}]},
    {dist:85,max:1500,parts:[{geo:far,mat:flowerMat,receive:false}]},
  ]));
}
function plantFlower(x,z,species,h){
  if(inRiver(x,z,.3)||onPath(x,z))return;
  const s=.5+h*.55,v=.82+rand()*.3;
  flowerFields[species].add(x,terrainY(x,z),z,rand()*TAU,s,s*(.85+rand()*.35),s,[v,v*(.94+rand()*.1),v*(.92+rand()*.14)],(rand()-.5)*.16,(rand()-.5)*.16);
}
// Las 5600 flores originales, repartidas por todo el mapa.
const COUNT=5600;
for(let i=0;i<COUNT;i++){
  let x=(rand()-.5)*220,z=(rand()-.5)*220;
  if(inRiver(x,z,.6))x+=x>riverX(z)?9:-9;
  plantFlower(x,z,Math.floor(rand()*J.SPECIES_COUNT),.48+rand()*.82);
}
// Macizos de una misma especie: manchas de color que componen el jardín.
function drift(cx,cz,r,species,n,h){for(let i=0;i<n;i++){const a=rand()*TAU,q=Math.pow(rand(),.65)*r;plantFlower(cx+Math.cos(a)*q,cz+Math.sin(a)*q,rand()<.86?species:(species+1)%J.SPECIES_COUNT,h*(.7+rand()*.6));}}
for(let z=13;z>-95;z-=4.6){const side=(Math.round(z/4.6)%2)?1:-1;
  drift(pathX(z)+side*(2.6+rand()*1.8),z+(rand()-.5)*3,1.5+rand()*1.3,Math.floor(rand()*9),22,.5+rand()*.45);
  drift(pathX(z)-side*(3.4+rand()*3.5),z+(rand()-.5)*4,1.4+rand()*1.8,Math.floor(rand()*9),16,.6+rand()*.55);
}
// Primer plano del punto de partida.
[[2.4,8.5,0],[3.6,5.5,6],[2.2,2.5,4],[5.5,9,1],[-2.6,7.5,3],[6,1,7],[3,-3,2]].forEach(([dx,z,sp])=>drift(pathX(z)+dx,z,1.3,sp,20,.55));
for(let i=0;i<130;i++)drift((rand()-.5)*120,(rand()-.5)*120,1.2+rand()*2.4,Math.floor(rand()*9),12+Math.floor(rand()*14),.45+rand()*.6);

// Florecillas silvestres
const tinyFields=[0xfff6e8,0x9fb6ff,0xffd84a,0xf7a8d0].map(c=>new Scatter(scene,[
  {dist:8,max:110,parts:[{geo:J.tinyFlowerGeometry(c,0),mat:flowerMat,depth:flowerDepth,cast:true}]},
  {dist:30,max:520,parts:[{geo:J.tinyFlowerGeometry(c,1),mat:flowerMat}]},
]));
for(let i=0;i<1100;i++){
  const near=i<550,cx=near?pathX(20-i%110)+(rand()-.5)*16:(rand()-.5)*180,cz=near?20-i%110+(rand()-.5)*3:(rand()-.5)*180,kind=Math.floor(rand()*4);
  for(let k=0;k<4;k++){const x=cx+(rand()-.5)*1.8,z=cz+(rand()-.5)*1.8;if(inRiver(x,z)||onPath(x,z,-.3))continue;const s=.7+rand()*.7;tinyFields[kind].add(x,terrainY(x,z),z,rand()*TAU,s,s,s);}
}

// Hierba alta: matas densas cerca, versión ligera en la distancia.
const grass=new Scatter(scene,[
  {dist:15,max:4200,parts:[{geo:J.grassGeometry(13,4,.022,.36),mat:grassMat}]},
  {dist:46,max:9000,parts:[{geo:J.grassGeometry(5,2,.042,.36),mat:grassMat}]},
]);
function plantGrass(x,z,k){
  if(inRiver(x,z,-.4))return;
  const pd=Math.abs(x-pathX(z));if(pd<.75||(pd<1.4&&rand()<.7))return;
  const patch=J.vnoise(x*.16+70,z*.16+70,4096,4096);
  const s=(.5+rand()*.55+Math.max(0,patch-.45)*1.3)*k*(pd<2?.65:1);
  const warm=J.vnoise(x*.07+10,z*.07+10,4096,4096);
  grass.add(x,terrainY(x,z),z,rand()*TAU,s,s*(.75+rand()*.55),s,[.75+warm*.55,.85+warm*.22,.8+rand()*.2]);
}
for(let gz=-110;gz<110;gz+=.82)for(let gx=-110;gx<110;gx+=.82){
  const central=Math.abs(gx)<60&&Math.abs(gz)<60;
  if(!central&&rand()<.55)continue;
  plantGrass(gx+(rand()-.5)*.8,gz+(rand()-.5)*.8,central?1:1.3);
}
// Las 3000 briznas altas originales, ahora como matas más esbeltas.
for(let i=0;i<3000;i++)plantGrass((rand()-.5)*180,(rand()-.5)*180,1.45);

// Sotobosque: helechos, hojas anchas, tréboles, setas y pétalos caídos.
const ferns=new Scatter(scene,[
  {dist:14,max:120,parts:[{geo:J.fernGeometry(0),mat:leafyMat,depth:leafyDepth,cast:true}]},
  {dist:48,max:420,parts:[{geo:J.fernGeometry(1),mat:leafyMat}]},
]);
const broad=new Scatter(scene,[
  {dist:14,max:150,parts:[{geo:J.broadleafGeometry(0),mat:leafyMat,depth:leafyDepth,cast:true}]},
  {dist:48,max:460,parts:[{geo:J.broadleafGeometry(1),mat:leafyMat}]},
]);
const clover=new Scatter(scene,[{dist:19,max:520,parts:[{geo:J.cloverGeometry(),mat:leafyMat}]}]);
const petalsDown=new Scatter(scene,[{dist:18,max:600,parts:[{geo:J.fallenPetalGeometry(),mat:flowerMat}]}]);
const shrooms=new Scatter(scene,[{dist:24,max:90,parts:[{geo:J.mushroomGeometry(),mat:plantMaterial({plain:true,wind:{bend:0,push:0,flutter:0,trans:.3}}),cast:true}]}]);
function sprinkle(field,n,spread,sMin,sMax,opts={}){
  for(let i=0;i<n;i++){
    const near=rand()<(opts.near??.45);
    let z=near?18-rand()*75:(rand()-.5)*spread,x=near?pathX(z)+(rand()-.5)*26:(rand()-.5)*spread;
    if(inRiver(x,z,opts.margin??.2)||onPath(x,z,-.2))continue;
    const s=sMin+rand()*(sMax-sMin),v=.8+rand()*.35;
    field.add(x,terrainY(x,z)+(opts.lift||0),z,rand()*TAU,s,s,s,[v,v,v]);
  }
}
sprinkle(ferns,1100,190,.55,1.25);sprinkle(broad,1500,190,.55,1.3);sprinkle(clover,3200,150,.7,1.5);sprinkle(shrooms,200,120,.6,1.5);
sprinkle(petalsDown,2400,100,.6,1.2,{near:.7,lift:.012});
for(let i=0;i<500;i++){const z=18-rand()*90,x=pathX(z)+(rand()-.5)*2.4;if(!inRiver(x,z))petalsDown.add(x,terrainY(x,z)+.012,z,rand()*TAU,1,1,1,[1,.9+rand()*.1,.95]);}

// Juncos y nenúfares del río.
const reeds=new Scatter(scene,[
  {dist:18,max:110,parts:[{geo:J.reedGeometry(0),mat:leafyMat,depth:leafyDepth,cast:true}]},
  {dist:75,max:600,parts:[{geo:J.reedGeometry(1),mat:leafyMat}]},
]);
const pads=new Scatter(scene,[{dist:70,max:420,parts:[{geo:J.lilypadGeometry(),mat:plantMaterial({plain:true,wind:{bend:0,push:0,flutter:.003,trans:.2}})}]}]);
for(let z=-112;z<112;z+=1.25)for(const side of[-1,1]){
  if(J.vnoise(z*.11+side*9+50,3,4096,4096)<.44)continue;
  const x=riverX(z)+side*(5+rand()*1.5)/.9,s=.7+rand()*.65;reeds.add(x,terrainY(x,z),z+rand(),rand()*TAU,s,s,s);
}
for(let i=0;i<150;i++){const z=(rand()-.5)*200,cx=riverX(z)+(rand()<.5?-1:1)*(2+rand()*2);for(let k=0;k<3;k++){const s=.25+rand()*.45;pads.add(cx+(rand()-.5)*1.8,WATER_Y+.012,z+(rand()-.5)*1.8,rand()*TAU,s,s,s);}}

/* ---------- Piedras ---------- */
const rockMat=new THREE.MeshStandardMaterial({vertexColors:true,map:textures.rock.map,normalMap:textures.rock.normalMap,roughness:.86,envMapIntensity:.4});
const rocks=[0,1].map(v=>new Scatter(scene,[
  {dist:20,max:130,parts:[{geo:J.rockGeometry(3,v*5+1),mat:rockMat,cast:true}]},
  {dist:80,max:500,parts:[{geo:J.rockGeometry(1,v*5+1),mat:rockMat}]},
]));
const pebbles=new Scatter(scene,[{dist:17,max:1100,parts:[{geo:J.rockGeometry(1,3),mat:rockMat}]}]);
function stone(field,x,z,s,sink=.25){field.add(x,terrainY(x,z)-s*sink*.4,z,rand()*TAU,s,s*(.6+rand()*.5),s*(.7+rand()*.6),null,(rand()-.5)*.25,(rand()-.5)*.25);}
for(let i=0;i<520;i++){const z=(rand()-.5)*220,x=riverX(z)+(rand()<.5?-1:1)*(4.3+rand()*2.4)/.9;stone(rocks[i%2],x,z,.12+Math.pow(rand(),3)*.75);}
for(let i=0;i<240;i++){const x=(rand()-.5)*180,z=(rand()-.5)*180;if(!inRiver(x,z)&&!onPath(x,z,.6))stone(rocks[i%2],x,z,.14+Math.pow(rand(),2)*.8,.6);}
for(let z=16;z>-100;z-=.22){
  for(let k=0;k<2;k++){const side=rand()<.5?-1:1;stone(pebbles,pathX(z)+side*(.75+rand()*.6),z+rand()*.3,.025+Math.pow(rand(),3)*.11);}
  if(rand()<.5)stone(pebbles,pathX(z)+(rand()-.5)*1.3,z,.012+rand()*.025,.8);
}
// Losas gastadas en el sendero.
const slabGeo=new THREE.SphereGeometry(1,28,14);{const p=slabGeo.attributes.position,uv=slabGeo.attributes.uv,colors=[];
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const edge=.82+J.vnoise(x*2.1+20,z*2.1+20,4096,4096)*.36,grain=J.vnoise(x*6+50,z*6+50,4096,4096);
    // cara superior aplanada con leve relieve y borde redondeado
    p.setXYZ(i,x*edge,clamp(y*2.2,-1,.8)+(grain-.5)*.22,z*edge);uv.setXY(i,x*.55+.5,z*.55+.5);
    const t=col('#8c857a').lerp(col('#565c38'),smooth(.62,.95,Math.hypot(x,z))*.75);colors.push(t.r,t.g,t.b);
  }
  slabGeo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));slabGeo.computeVertexNormals();}
const slabMat=new THREE.MeshStandardMaterial({vertexColors:true,map:textures.rock.map,normalMap:textures.rock.normalMap,roughness:.84,envMapIntensity:.3});
slabMat.color.setRGB(2.6,2.55,2.5);
const slabs=new Scatter(scene,[{dist:55,max:200,parts:[{geo:slabGeo,mat:slabMat}]}]);
for(let z=14;z>-100;z-=.95){const x=pathX(z)+(rand()-.5)*.35;if(!inRiver(x,z))slabs.add(x,terrainY(x,z)-.012,z,rand()*TAU,.3+rand()*.14,.04,.24+rand()*.13);}

/* ---------- Árboles y arbustos ---------- */
const barkMat=J.windify(new THREE.MeshStandardMaterial({vertexColors:true,map:textures.bark.map,normalMap:textures.bark.normalMap,roughness:.95,envMapIntensity:.3}),{bend:.004,push:0,flutter:0,trans:0});
const treeWind={bend:.012,push:0,flutter:.12,trans:.85};
function crownMaterials(tex){return{
  mat:J.windify(new THREE.MeshStandardMaterial({vertexColors:true,map:tex,alphaTest:.45,side:THREE.DoubleSide,roughness:.8,envMapIntensity:.35}),treeWind),
  depth:J.depthMaterial(treeWind,tex)};}
const blossomM=crownMaterials(J.clumpTexture(true)),greenM=crownMaterials(J.clumpTexture(false));
function treeField(seed,blossom){
  const hi=J.treeGeometry(seed,blossom,0),lo=J.treeGeometry(seed,blossom,1),m=blossom?blossomM:greenM;
  return new Scatter(scene,[
    {dist:34,max:14,parts:[{geo:hi.wood,mat:barkMat,cast:true},{geo:hi.crown,mat:m.mat,depth:m.depth,cast:true}]},
    {dist:170,max:200,parts:[{geo:lo.wood,mat:barkMat},{geo:lo.crown,mat:m.mat,receive:false}]},
  ],{reflect:true,noQuality:true});
}
const sakura=[treeField(3,true),treeField(11,true)],oaks=[treeField(5,false),treeField(17,false)];
function plantTree(field,x,z,s){if(!inRiver(x,z,1)&&!onPath(x,z,1.6))field.add(x,terrainY(x,z)-.05,z,rand()*TAU,s,s*(.85+rand()*.3),s);}
// Cerezos que enmarcan la vista inicial y el sendero.
[[-8.5,0,1.15],[9,-7,1],[-11,-24,1.35],[7.5,-36,1.2],[-9,15,.95],[31,-14,1.25],[-21,-9,1.1],[35,9,1.05],[2,-58,1.4],[-17,-48,1.2]].forEach((p,i)=>plantTree(sakura[i%2],pathX(p[1])+p[0],p[1],p[2]));
for(let i=0;i<46;i++)plantTree(sakura[i%2],(rand()-.5)*190,(rand()-.5)*190,.8+rand()*.6);
for(let i=0;i<150;i++){let x=(rand()-.5)*200,z=(rand()-.5)*200;if(Math.hypot(x,z-6)>24)plantTree(oaks[i%2],x,z,.8+rand()*.9);}
for(let i=0;i<260;i++){const a=rand()*TAU,r=86+rand()*34;plantTree(oaks[i%2],Math.cos(a)*r,Math.sin(a)*r,1+rand()*1.3);}
const bushGeo=J.treeGeometry(23,false,0).crown;bushGeo.translate(0,-2.9,0);bushGeo.scale(.34,.3,.34);bushGeo.translate(0,.3,0);
const bushLow=J.treeGeometry(23,false,1).crown;bushLow.translate(0,-2.9,0);bushLow.scale(.34,.3,.34);bushLow.translate(0,.3,0);
const bushes=new Scatter(scene,[
  {dist:18,max:60,parts:[{geo:bushGeo,mat:greenM.mat,depth:greenM.depth,cast:true}]},
  {dist:70,max:320,parts:[{geo:bushLow,mat:greenM.mat}]},
]);
for(let i=0;i<520;i++){const x=(rand()-.5)*200,z=(rand()-.5)*200;if(!inRiver(x,z,.5)&&!onPath(x,z,2.2)&&Math.hypot(x,z-10)>7){const s=.5+rand()*.8,v=.7+rand()*.4;bushes.add(x,terrainY(x,z)-.1,z,rand()*TAU,s,s*(.7+rand()*.5),s,[v,v,v*.9]);}}

const scatters=[...flowerFields,...tinyFields,grass,ferns,broad,clover,petalsDown,shrooms,reeds,pads,...rocks,pebbles,slabs,...sakura,...oaks,bushes];

/* ---------- Montañas lejanas ---------- */
{
  const mountainMat=new THREE.MeshStandardMaterial({vertexColors:true,map:textures.rock.map,roughness:1,envMapIntensity:.25});
  for(let i=0;i<34;i++){
    const a=i/34*TAU,r=132+rand()*14,x=Math.cos(a)*r,z=Math.sin(a)*r,h=14+rand()*18,w=19+rand()*18;
    const g=new THREE.SphereGeometry(1,44,28),p=g.attributes.position,uv=g.attributes.uv,colors=[],v=new V3();
    for(let k=0;k<p.count;k++){
      v.fromBufferAttribute(p,k);
      const ridge=1-Math.abs(J.fbm(v.x*.31+i*.13,v.z*.31+v.y*.17,8,5)-.5)*2;
      const n=J.fbm(v.z*.5+i*.29,v.x*.5-v.y*.35,16,4);
      v.multiplyScalar(.62+Math.pow(ridge,2.2)*.5+n*.22);
      v.y*=v.y>0?.85+Math.max(0,v.y)*.35:1;
      p.setXYZ(k,v.x,v.y,v.z);uv.setXY(k,uv.getX(k)*9,uv.getY(k)*5);
      const c=col('#31452c').lerp(col('#7d6a78'),smooth(.02,.55,v.y+(n-.5)*.5));c.lerp(col('#e8d3d6'),smooth(.82,1.05,v.y+(ridge-.8)*.4));
      c.multiplyScalar(.75+ridge*.45);colors.push(c.r,c.g,c.b);
    }
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));g.computeVertexNormals();
    const m=new THREE.Mesh(g,mountainMat);m.scale.set(w,h,w*.72);m.position.set(x,terrainY(x,z)+h*.3,z);m.rotation.y=-a;m.layers.enable(1);scene.add(m);
  }
}

/* ---------- Planeta anillado ---------- */
const planet=new THREE.Group();planet.position.set(-58,61,-145);scene.add(planet);
const planetMap=J.planetTexture();
const sphere=new THREE.Mesh(new THREE.SphereGeometry(19,96,64),new THREE.MeshStandardMaterial({map:planetMap,roughness:.95,emissive:0xffffff,emissiveMap:planetMap,emissiveIntensity:.07,fog:false}));planet.add(sphere);
const atmosphere=new THREE.Mesh(new THREE.SphereGeometry(20.3,64,48),new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.BackSide,
  vertexShader:`varying vec3 vN; varying vec3 vV; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=-mv.xyz; gl_Position=projectionMatrix*mv; }`,
  fragmentShader:`varying vec3 vN; varying vec3 vV; void main(){ float f=clamp(-dot(normalize(vN),normalize(vV))/0.36,0.0,1.0); gl_FragColor=vec4(vec3(1.0,0.55,0.48)*pow(f,2.2)*0.55,1.0); }`}));planet.add(atmosphere);
function ringMesh(inner,outer,opacity,tint){
  const g=new THREE.RingGeometry(inner,outer,160,1),p=g.attributes.position,uv=g.attributes.uv;
  for(let i=0;i<p.count;i++){const r=Math.hypot(p.getX(i),p.getY(i));uv.setXY(i,(r-inner)/(outer-inner),.5);}
  const m=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:tint,map:J.ringTexture(),side:THREE.DoubleSide,transparent:true,opacity,roughness:.95,depthWrite:false,emissive:0x3a2a28,fog:false}));
  m.rotation.x=Math.PI/2.35;planet.add(m);return m;
}
ringMesh(24.5,39,.85,0xf2d3bb);ringMesh(40,43,.5,0xab8d96);
planet.traverse(o=>o.layers.enable(1));

/* ---------- Estrellas ---------- */
const dotTex=J.softDot();
const starGeo=new THREE.BufferGeometry(),starPos=[];for(let i=0;i<1800;i++){let a=rand()*TAU,y=rand()*2-1,r=340;let q=Math.sqrt(1-y*y);starPos.push(r*q*Math.cos(a),r*y,r*q*Math.sin(a))}starGeo.setAttribute('position',new THREE.Float32BufferAttribute(starPos,3));const stars=new THREE.Points(starGeo,new THREE.PointsMaterial({color:0xffffff,size:2,map:dotTex,transparent:true,opacity:.68,sizeAttenuation:false,depthWrite:false,fog:false}));scene.add(stars);

/* ---------- Nubes ---------- */
const clouds=[],puff=J.puffTexture();const cloudMat=new THREE.SpriteMaterial({map:puff,color:0xd9d9ed,transparent:true,opacity:.25,depthWrite:false,fog:true});
for(let i=0;i<22;i++){let g=new THREE.Group();let x=(rand()-.5)*230,z=(rand()-.5)*230,y=30+rand()*24;for(let j=0;j<5;j++){const b=new THREE.Sprite(cloudMat),s=8+rand()*11;b.scale.set(s*1.7,s*.75,1);b.position.set((j-2)*4.5+(rand()-.5)*4,(rand()-.5)*2.5,(rand()-.5)*5);b.layers.enable(1);g.add(b)}g.position.set(x,y,z);scene.add(g);clouds.push(g)}

/* ---------- Mariposas ---------- */
const butterflies=[];{
  const wingShape=new THREE.Shape();wingShape.moveTo(0,.02);wingShape.bezierCurveTo(.05,.2,.24,.24,.27,.13);wingShape.bezierCurveTo(.27,.03,.17,0,.1,-.005);wingShape.bezierCurveTo(.2,-.05,.19,-.17,.1,-.16);wingShape.bezierCurveTo(.04,-.15,.01,-.07,0,-.03);
  const wingTex=J.wingTexture(),bodyMat=new THREE.MeshStandardMaterial({color:col('#2c2025'),roughness:.7});
  const mats=[0xf5a5c4,0xf4d28e,0xc4a5f5].map(c=>new THREE.MeshStandardMaterial({color:col('#'+c.toString(16)),map:wingTex,side:THREE.DoubleSide,roughness:.55,emissive:col('#'+c.toString(16)),emissiveMap:wingTex,emissiveIntensity:.14}));
  const right=new THREE.ShapeGeometry(wingShape,10);{const p=right.attributes.position,uv=right.attributes.uv;for(let i=0;i<p.count;i++)uv.setXY(i,p.getX(i)/.27,p.getY(i)/.42+.5);}right.rotateX(-Math.PI/2);
  const left=right.clone();left.scale(-1,1,1);
  const bodyGeo=new THREE.CylinderGeometry(.014,.007,.2,7);bodyGeo.rotateX(Math.PI/2);
  for(let i=0;i<28;i++){let g=new THREE.Group();for(const geo of[left,right]){const w=new THREE.Mesh(geo,mats[i%3]);w.castShadow=true;g.add(w)}g.add(new THREE.Mesh(bodyGeo,bodyMat));g.scale.setScalar(.75+rand()*.45);scene.add(g);butterflies.push({g,phase:rand()*6.28,r:4+rand()*18,speed:.3+rand()*.45,baseY:.9+rand()*2.2});}
}

/* ---------- Luciérnagas ---------- */
const fireGeo=new THREE.BufferGeometry(),firePos=[],fireBase=[];for(let i=0;i<95;i++){const p=[(rand()-.5)*70,.5+rand()*4,(rand()-.5)*70];firePos.push(...p);fireBase.push([...p,rand()*TAU])}fireGeo.setAttribute('position',new THREE.Float32BufferAttribute(firePos,3));
const fireMat=new THREE.PointsMaterial({color:new THREE.Color(2.6,4,1.1),size:.2,map:dotTex,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false});const fireflies=new THREE.Points(fireGeo,fireMat);fireflies.frustumCulled=false;scene.add(fireflies);

/* ---------- Polen y motas de luz ---------- */
const pollenGeo=new THREE.BufferGeometry(),pollenPos=[],pollenBase=[];for(let i=0;i<180;i++){let x=(rand()-.5)*105,y=.7+rand()*5,z=(rand()-.5)*105;pollenPos.push(x,y,z);pollenBase.push([x,y,z,rand()*6.28]);}pollenGeo.setAttribute('position',new THREE.Float32BufferAttribute(pollenPos,3));
const pollen=new THREE.Points(pollenGeo,new THREE.PointsMaterial({color:0xffe5ae,size:.07,map:dotTex,transparent:true,opacity:.7,depthWrite:false,blending:THREE.AdditiveBlending}));pollen.frustumCulled=false;scene.add(pollen);
// Polvo en suspensión alrededor del explorador (se ilumina a contraluz).
const DUST=420,dustGeo=new THREE.BufferGeometry(),dustPos=new Float32Array(DUST*3),dustBase=[];for(let i=0;i<DUST;i++)dustBase.push([rand()*24,rand()*4.5,rand()*24,rand()*TAU]);
dustGeo.setAttribute('position',new THREE.BufferAttribute(dustPos,3));
const dustMat=new THREE.PointsMaterial({color:0xffd9a0,size:.022,map:dotTex,transparent:true,opacity:.5,depthWrite:false,blending:THREE.AdditiveBlending});const dust=new THREE.Points(dustGeo,dustMat);dust.frustumCulled=false;scene.add(dust);

/* ---------- Controlador en primera persona ---------- */
let yaw=0,pitch=0,locked=false,started=false,velocityY=0,onGround=true,bob=0;const keys={};const player={x:0,z:12,speed:8};camera.position.set(player.x,terrainY(0,12)+1.72,player.z);camera.rotation.order='YXZ';
function lock(){canvas.requestPointerLock?.()}document.addEventListener('pointerlockchange',()=>{locked=document.pointerLockElement===canvas;if(started&&!locked)document.getElementById('pause').hidden=false;else document.getElementById('pause').hidden=true});document.addEventListener('mousemove',e=>{if(!locked)return;yaw-=e.movementX*.0022;pitch-=e.movementY*.0018;pitch=clamp(pitch,-1.35,1.35)});window.addEventListener('keydown',e=>{keys[e.code]=true;if(['Space','ArrowUp','ArrowDown'].includes(e.code))e.preventDefault();if(e.code==='Space'&&onGround&&started){velocityY=7.2;onGround=false}});window.addEventListener('keyup',e=>keys[e.code]=false);
function startGame(){started=true;document.getElementById('welcome').classList.add('out');document.getElementById('hud').hidden=false;setTimeout(lock,500)}document.getElementById('start').addEventListener('click',startGame);document.getElementById('resume').addEventListener('click',lock);canvas.addEventListener('click',()=>{if(started&&!locked)lock()});

/* ---------- Sonido ambiental ---------- */
let audioCtx=null,master=null,windOsc=null,audioOn=false;function audioStart(){if(!audioCtx){audioCtx=new(window.AudioContext||window.webkitAudioContext)();master=audioCtx.createGain();master.gain.value=.10;master.connect(audioCtx.destination);let buffer=audioCtx.createBuffer(1,audioCtx.sampleRate*2,audioCtx.sampleRate),d=buffer.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*.18;let src=audioCtx.createBufferSource();src.buffer=buffer;src.loop=true;let filter=audioCtx.createBiquadFilter();filter.type='lowpass';filter.frequency.value=480;let gain=audioCtx.createGain();gain.gain.value=.24;src.connect(filter);filter.connect(gain);gain.connect(master);src.start();windOsc={gain};}}
document.getElementById('sound').addEventListener('click',()=>{audioStart();audioCtx.resume?.();audioOn=!audioOn;master.gain.setTargetAtTime(audioOn ? .10 : 0,audioCtx.currentTime,.15);document.getElementById('sound').style.opacity=audioOn?1:.45});

/* ---------- Ciclo día / noche ---------- */
// Ciclo de 210 s como el original, con la hora dorada más larga. [segundo, hora]
const TIMELINE=[[0,17.25],[95,18.05],[118,19.3],[130,20.5],[160,29],[180,31.2],[196,36],[210,41.25]];
function hourAt(t){const s=t%210;let i=1;while(TIMELINE[i][0]<s)i++;const[a,ha]=TIMELINE[i-1],[b,hb]=TIMELINE[i];return(ha+(hb-ha)*(s-a)/(b-a))%24;}
const fixedHour=params.has('hora')?parseFloat(params.get('hora'))%24:null;
const KEY={ // cielo alto, horizonte, sol, niebla
  night:['#070b22','#1b2142','#8fa8ff','#1c2140'],
  dusk:['#3b3f7c','#f08a7a','#ff9a5c','#a8707c'],
  gold:['#5a78b4','#f6b99a','#ffc27a','#c29a92'],
  day:['#4f88d0','#bcd8ee','#fff0d8','#a9c0cc'],
};
const K={};for(const n in KEY)K[n]=KEY[n].map(col);
const light={sunDir:new V3(),sunColor:new THREE.Color(),fogColor:new THREE.Color(),fogDensity:.02,rayStrength:.6,exposure:1,night:0,time:0};
const skyTop=new THREE.Color(),horizon=new THREE.Color(),fogCol=light.fogColor;const clockEl=document.getElementById('clock'),phaseEl=document.getElementById('phase');
const moonDir=new V3(.35,.62,-.7).normalize(),tmpDir=new V3(),camSpace=new V3();
let elapsed=0,lastLabel='';
function updateTime(t){
  const h=fixedHour??hourAt(t);
  const alt=Math.sin((h-6)/12.6*Math.PI);                 // altura del sol según el reloj
  const day=smooth(-.14,.22,alt),night=1-day,gold=1-smooth(.12,.75,Math.abs(alt)),dusk=1-smooth(0,.32,Math.abs(alt-.02));
  const blend=(i,out)=>{out.copy(K.night[i]).lerp(K.day[i],day);out.lerp(K.gold[i],gold);return out.lerp(K.dusk[i],dusk*.8);};
  blend(0,skyTop);blend(1,horizon);blend(2,light.sunColor);blend(3,fogCol);
  const az=.5+(h-17.3)*.27,el=Math.max(.13,Math.asin(clamp(alt,-1,1))*.8);
  tmpDir.set(Math.sin(az)*Math.cos(el),Math.sin(el),-Math.cos(az)*Math.cos(el));
  const moon=1-smooth(-.22,-.02,alt);
  light.sunDir.copy(tmpDir).lerp(moonDir,moon).normalize();
  if(moon>0)light.sunColor.lerp(K.night[2],moon);
  // El sol se apaga al cruzar el horizonte antes de ceder el sitio a la luna.
  sun.intensity=moon>.5?.55*smooth(.5,1,moon):2.7*smooth(-.2,.18,alt)+.02;
  sun.color.copy(light.sunColor);
  hemi.color.copy(skyTop).lerp(horizon,.55).lerp(col('#ffffff'),.25);hemi.groundColor.copy(col('#4a3a22')).lerp(col('#10141f'),night);
  hemi.intensity=.5+day*.28;
  bounce.color.copy(horizon);bounce.intensity=.1+gold*.28+day*.1;
  skyUniforms.uTop.value.copy(skyTop);skyUniforms.uHorizon.value.copy(horizon);skyUniforms.uSunDir.value.copy(light.sunDir);skyUniforms.uSunColor.value.copy(light.sunColor);skyUniforms.uNight.value=night;skyUniforms.uTime.value=t;
  scene.background.copy(skyTop);scene.fog.color.copy(fogCol);scene.fog.density=.0046;
  light.night=night;light.time=t;
  light.fogDensity=.01+dusk*.007+night*.006+(1-smooth(0,2.5,Math.abs(h-6.3)))*.04;
  light.rayStrength=(.22+gold*.2)*(1-night*.82);
  light.exposure=.9+night*.42-day*(1-gold)*.06;
  fireMat.opacity=night*.95;stars.material.opacity=Math.max(0,night-.15);stars.visible=night>.2;
  envFloor.material.color.copy(hemi.groundColor).multiplyScalar(.6);
  cloudMat.color.copy(horizon).lerp(col('#ffffff'),.35).multiplyScalar(1-night*.75);
  planet.rotation.y+=.00008;
  const hh=Math.floor(h),mm=Math.floor((h-hh)*60);
  const label=String(hh).padStart(2,'0')+':'+String(mm).padStart(2,'0');
  if(label!==lastLabel){lastLabel=label;clockEl.textContent=label;phaseEl.textContent=h<5.5?'NOCHE':h<7?'AMANECER':h<16?'DÍA':h<19?'ATARDECER':'NOCHE';}
}
function followShadow(){
  // El mapa de sombras acompaña al jugador, ajustado a la rejilla para que no parpadee.
  const texel=48/sun.shadow.mapSize.x,cx=camera.position.x-Math.sin(yaw)*9,cz=camera.position.z-Math.cos(yaw)*9;
  const q=new THREE.Quaternion().setFromUnitVectors(new V3(0,0,1),light.sunDir),inv=q.clone().invert();
  camSpace.set(cx,0,cz).applyQuaternion(inv);camSpace.x=Math.round(camSpace.x/texel)*texel;camSpace.y=Math.round(camSpace.y/texel)*texel;camSpace.applyQuaternion(q);
  sun.target.position.copy(camSpace);sun.position.copy(camSpace).addScaledVector(light.sunDir,60);
  bounce.target.position.copy(camSpace);bounce.position.copy(camSpace).add(tmpDir.set(-light.sunDir.x,.35,-light.sunDir.z).multiplyScalar(30));
}

/* ---------- Calidad y rendimiento ---------- */
let renderScale=1,detail=1;
function applySize(){
  const p=PRESETS[level];
  // Limita los píxeles internos para que las pantallas grandes sigan fluidas.
  const dpr=Math.min(devicePixelRatio,1.25,Math.sqrt(2.3e6/(innerWidth*innerHeight)))*p.scale*renderScale;
  renderer.setPixelRatio(dpr);renderer.setSize(innerWidth,innerHeight);
  if(post)post.setSize(innerWidth*dpr,innerHeight*dpr);
  reflectRT.setSize(Math.round(innerWidth*dpr*.4),Math.round(innerHeight*dpr*.4));
}
function applyLevel(){
  const p=PRESETS[level];detail=p.detail;
  if(post)Object.assign(post.quality,{ao:p.ao,dof:p.dof,rays:p.rays});
  if(sun.shadow.mapSize.x!==p.shadow){sun.shadow.mapSize.set(p.shadow,p.shadow);sun.shadow.map?.dispose();sun.shadow.map=null;}
  applySize();lastCull.x=1e9;
}
// Ajuste automático: si los FPS caen, baja resolución y luego detalle.
let frames=0,acc=0,warmup=4;
function adapt(dt){
  if(forced||!started||document.hidden)return;
  if(warmup>0){warmup-=dt;return;}
  frames++;acc+=dt;if(acc<2.5)return;
  const fps=frames/acc;frames=0;acc=0;
  if(fps<38){if(renderScale>.8){renderScale=Math.max(.8,renderScale-.1);applySize();}else if(level==='alta'){level='media';renderScale=1;applyLevel();warmup=2;}else if(level==='media'){level='baja';renderScale=1;applyLevel();warmup=2;}else if(renderScale>.65){renderScale-=.08;applySize();}}
  else if(fps>57&&renderScale<1){renderScale=Math.min(1,renderScale+.05);applySize();}
}
const lastCull={x:1e9,z:0,yaw:0};
function cull(){
  const x=camera.position.x,z=camera.position.z;
  if(Math.hypot(x-lastCull.x,z-lastCull.z)<1.2&&Math.abs(yaw-lastCull.yaw)<.09)return;
  lastCull.x=x;lastCull.z=z;lastCull.yaw=yaw;
  const fx=-Math.sin(yaw),fz=-Math.cos(yaw);
  for(const s of scatters)s.update(x,z,fx,fz,detail);
}

/* ---------- Bucle principal ---------- */
const clock=new THREE.Clock();
function frame(dt){
  elapsed+=dt;windUniforms.time.value=elapsed;updateTime(elapsed);
  windUniforms.strength.value=.34+Math.sin(elapsed*.23)*.07+Math.sin(elapsed*.57)*.04;
  let moving=false;
  if(locked){let f=(keys.KeyW?1:0)-(keys.KeyS?1:0),s=(keys.KeyD?1:0)-(keys.KeyA?1:0);let len=Math.hypot(f,s)||1;f/=len;s/=len;let dx=(-Math.sin(yaw)*f+Math.cos(yaw)*s)*player.speed*dt,dz=(-Math.cos(yaw)*f-Math.sin(yaw)*s)*player.speed*dt;player.x+=dx;player.z+=dz;player.x=clamp(player.x,-118,118);player.z=clamp(player.z,-118,118);moving=Math.abs(f)+Math.abs(s)>.1;velocityY-=18*dt;
    let floor=Math.max(terrainY(player.x,player.z),WATER_Y-.25)+1.72;
    let y=Math.max(floor,camera.position.y+velocityY*dt);
    if(onGround&&velocityY<=0&&y-floor<.3)y+=(floor-y)*Math.min(1,dt*14);
    camera.position.set(player.x,y,player.z);
    if(camera.position.y<=floor+.06&&velocityY<=0){velocityY=0;onGround=true}else onGround=false;
    bob+=dt*(moving?10:2);camera.position.y+=moving&&onGround?Math.sin(bob)*.022:0;camera.rotation.order='YXZ';camera.rotation.y=yaw;camera.rotation.x=pitch;}
  J.uniforms.uPlayer.value.copy(camera.position);
  clouds.forEach((c,i)=>{c.position.x+=dt*(.18+i%3*.05);if(c.position.x>140)c.position.x=-140});
  butterflies.forEach((b,i)=>{let a=elapsed*b.speed+b.phase;const x=Math.sin(a)*b.r+Math.sin(b.phase)*8,z=Math.cos(a)*b.r+Math.cos(b.phase)*8;b.g.position.set(x,terrainY(x,z)+b.baseY+Math.sin(a*2)*.5+Math.sin(elapsed*5+b.phase)*.06,z);b.g.rotation.y=a+Math.PI/2;const flap=Math.sin(elapsed*13+b.phase)*.85+.15;b.g.children[0].rotation.z=-flap;b.g.children[1].rotation.z=flap});
  water.material.uniforms.uOpacity.value=.8+Math.sin(elapsed*1.3)*.05;water.material.uniforms.uTime.value=elapsed;
  const pp=pollenGeo.attributes.position;for(let i=0;i<pollenBase.length;i++){const b=pollenBase[i];pp.setY(i,b[1]+Math.sin(elapsed*.55+b[3])*.55);pp.setX(i,b[0]+Math.sin(elapsed*.24+b[3])*.35)}pp.needsUpdate=true;
  if(light.night>.05){const fp=fireGeo.attributes.position;for(let i=0;i<fireBase.length;i++){const b=fireBase[i];fp.setXYZ(i,b[0]+Math.sin(elapsed*.4+b[3])*1.1,b[1]+Math.sin(elapsed*.9+b[3]*2)*.5,b[2]+Math.cos(elapsed*.33+b[3])*1.1)}fp.needsUpdate=true;fireMat.size=.17+Math.sin(elapsed*3)*.035;}
  // Las motas viven en una caja que se repite alrededor de la cámara.
  const wrap=(v,c)=>c+((v-c)%24+36)%24-12;
  for(let i=0;i<DUST;i++){const b=dustBase[i];const x=wrap(b[0]+elapsed*.22+Math.sin(elapsed*.5+b[3])*.3,camera.position.x),z=wrap(b[2]+elapsed*.09,camera.position.z);dustPos[i*3]=x;dustPos[i*3+1]=camera.position.y-1.6+b[1]+Math.sin(elapsed*.4+b[3])*.25;dustPos[i*3+2]=z;}
  dustGeo.attributes.position.needsUpdate=true;dustMat.opacity=.55*(1-light.night*.7);
  camera.updateMatrixWorld();
  J.uniforms.uSunView.value.copy(light.sunDir).transformDirection(camera.matrixWorldInverse.copy(camera.matrixWorld).invert());
  J.uniforms.uSunColor.value.copy(sun.color).multiplyScalar(sun.intensity*.55);
  followShadow();cull();
  renderer.info.reset();
  updateEnvironment(elapsed);
  renderer.shadowMap.needsUpdate=true;
  renderReflection();
  if(post)post.render(scene,light);else{renderer.setRenderTarget(null);renderer.toneMappingExposure=light.exposure;renderer.render(scene,camera);}
}
function animate(){requestAnimationFrame(animate);const raw=clock.getDelta();adapt(raw);frame(Math.min(raw,.04));}
camera.rotation.set(0,0,0);
applyLevel();
window.addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();applySize();lastCull.x=1e9});
// Acceso para depuración y capturas.
J.debug={renderer,camera,scene,player,frame,get level(){return level},view(x,z,ya,pi=0,y){player.x=x;player.z=z;yaw=ya;pitch=pi;camera.position.set(x,y??terrainY(x,z)+1.72,z);camera.rotation.set(pi,ya,0,'YXZ');lastCull.x=1e9},setTime(s){elapsed=s}};
if(!params.has('manual'))animate();else{camera.aspect=innerWidth/innerHeight;frame(0);}
setTimeout(()=>{const loader=document.getElementById('loading');if(loader){loader.classList.add('done');setTimeout(()=>loader.remove(),650)}},1800);
})();
