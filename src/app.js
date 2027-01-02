import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {planWalk} from './walk_path.js';
import {floorAt,fitPlacement,canPlace} from './spatial.js';
import {gearModel,tableModel} from './gear.js';
import {TRESTLE,trestleTable} from './trestle.js';
import {buildCanvas,upgradeCanvas} from './canvas.js';
import {SIDES,isMural,sideOf,muralSpot,muralCells,wallPoint,buildMural,disposeMural} from './mural.js';
import {FOLD_HULL,buildFold,FOLD_FEET} from './fold.js';
import {VENT_HULL,buildVentPipe} from './ventpipe.js';
import {sampleSurface} from './hose-route.js';
import {HOLES,buildHose,buildHoseEnd,isHose} from './hose.js';
import {buildLegs,legExtent,planLegs} from './legs.js';
import {addPrints,buildPrints,isPrint,printsOn} from './prints.js';
import {SINK_HULL,buildSinkStand} from './sinkstand.js';
import {HUBCAP_HULL,buildHubcap} from './hubcap.js';
import {projectionFor} from './projection.js';
import {layoutItems,EVENT_SETUP,CONSOLE,GUITAR,SPEAKERS,PROJECTOR} from './layout-migration.js';
import {spreadLanes} from './wiring.js';
import {findOutlets,planPower,buildPower,disposePower,planSignals,buildSignals,updateLabelScale,resetLabelLayout,setLabelReadDirection} from './power.js';
import {TrackLighting,validateLighting,railPoint,stageLighting,defaultLighting,isLegacyStageLighting} from './track-lighting.js';
import {lightingEditor} from './lighting-ui.js';
import {ProjectorLighting,validateProjection} from './projector-lighting.js';
import {projectorEditor} from './projector-ui.js';
import {IndirectLighting} from './indirect-lighting.js';
import {SunkenLighting} from './sunken-lighting.js';
import {randomLayout,normalizeSeed} from './random-layout.js';
import {planDuct,buildDuct,normalizeDuctParams,isSharedDuctResource,MODE_KO as DUCT_MODE} from './duct.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {computeBoundsTree,acceleratedRaycast} from 'three-mesh-bvh';
import {planShots,stageFov,cropFov,cropRect} from './render-shots.js';
import {PathRender,skyFrom} from './path-render.js';
import {buildCta,disposeCta,reflectionStage,CTA_OUTLINE} from './cta.js';
import {ARRANGE,artworkLayout,buildArtwork,wallFromRay,nearestWall,wallFit,clampCenter} from './artworks.js';
THREE.Mesh.prototype.raycast=acceleratedRaycast;

const $=q=>document.querySelector(q),$$=q=>[...document.querySelectorAll(q)];
const input=JSON.parse($('#layout-data').textContent), spaces=input.spaces;
let library=input.objects,byId=new Map(library.map(o=>[o.id,o]));
let spaceId='nightshift',room=spaces.nightshift,meta=room.metadata,W,D,H,eave,ridgeY,bounds,cx,cy;
const STATION_UID='station';
let station=null,stationRoot=null;
const isGear=()=>spaceId==='spacehim';
// Wall-hung artworks (WESS+ only), kept apart from the 20-object library.
const artDefs=new Map((input.artworks||[]).map(a=>[a.id,a]));
const hasArtworks=()=>spaceId==='wess'&&artDefs.size>0;
let artworks=[],wallMeshes=[];
const isSunken=()=>spaceId==='sunken';
// Sunken gets the large spiral/flex ducts; Night Shift the R01 곡관 파이프 (PVC Ø110) profile.
const hasDucts=()=>isSunken();
const ductProfile=()=>isSunken()?'duct':'pipe',DW=()=>isSunken()?'덕트':'파이프';
const spaceName=()=>spaceId==='wess'?'WESS+':isGear()?'공간 힘':isSunken()?'Sunken':'Night Shift';
const NIGHT_PIECES=['CTA','CANVAS','CANVAS162','MURAL','FOLD','VENT','SINK','R07','T3','BOOKS','BOOKW','BOOKB','LEAF','HOSE160','HOSE120','HOSE400'];
// The wheel cover is a shared object; in Night Shift it can also go flat on a wall at any height.
const nightPiece=id=>input.furniture.find(o=>o.id===id)||{...input.objects.find(o=>o.id===id),free:true,recommend:['free','벽에 걸린 높이로 띄우기'],start:{x:2.25,y:4.55,rotation:0,height:1.2}};
function setRoomData(id){
 station=null;
 spaceId=id;room=spaces[id];meta=room.metadata;W=meta.width_m;D=meta.depth_m;H=meta.ridge_m;eave=meta.eave_m;ridgeY=meta.ridge_y_m;
 bounds=meta.bounds||{min:[0,0],max:[W,D]};cx=(bounds.min[0]+bounds.max[0])/2;cy=(bounds.min[1]+bounds.max[1])/2;
 // Night Shift offers only the pieces modelled for its show (data/furniture.json).
 library=isGear()?input.equipment:id==='nightshift'?NIGHT_PIECES.map(nightPiece):input.objects;byId=new Map(library.map(o=>[o.id,o]));
}
setRoomData(spaceId);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const round=v=>Math.round(v*100)/100;
const roofZ=y=>meta.roof_type==='flat'?meta.ceiling_m:eave+(H-eave)*(y<=ridgeY?y/ridgeY:(D-y)/(D-ridgeY));
const MODE={floor:'바닥 직접',plinth:'낮은 좌대',legs:'각목 다리',rod:'봉 좌대',hang:'천장 행잉',stand:'스피커 스탠드',free:'자유 높이'};
// Furniture stands on the floor, except pieces marked `free`: those take every mount, plus
// 'free' - any height with no support drawn, e.g. hung on a wall.
const onFloorOnly=o=>!!o?.furniture&&!o.free;
const modesOf=o=>onFloorOnly(o)?['floor']:isMural(o)?['free']:isPrint(o)?['floor','free','plinth']:isHose(o)?['floor','free','hang']:o.free?['free','floor','plinth','legs','rod','hang']:Object.keys(MODE).filter(k=>k!=='free');
const minHeight=it=>it.mode==='free'?.02:it.mode==='legs'?.05:.30;
const upgradeLayout=data=>upgradeCanvas(data,(input.furniture||[]).find(o=>o.id==='CANVAS'));
const GEAR_RECS={K8:['stand','삼각 스탠드 포함 · 높이 조절'],MIXER:['floor','컨트롤 데스크 위 · XLR로 스피커 2대와 발표 노트북 연결'],PROJECTOR:['floor','투사 벽 가까이 바닥 설치 · 0.3:1'],DESK:['floor','관객 기준 화면 왼쪽 · 관객을 향해 30°'],CHAIR:['floor','데스크 앞 · 등받이 반대쪽이 정면'],STREAM_DESK:['floor','화면 오른쪽에 90° · 모니터가 벽을 향함'],CAMERA:['floor','객석 뒤 · 렌즈가 화면을 향하게'],FOLDING:['floor','화면 앞에 자유롭게'],GUITAR:['floor','관객 기준 화면 오른쪽 · 객석을 향해']};
const RECS={CTA:['floor','바닥에 놓기'],CANVAS:['free','벽에 걸린 높이로 띄우기'],CANVAS162:['free','벽에 걸린 높이로 띄우기'],MURAL:['free','벽면에 그리기'],FOLD:['floor','삼각 발판으로 바닥에 세우기'],VENT:['floor','나무 좌대로 바닥에 세우기'],SINK:['floor','나무 좌대로 바닥에 세우기'],BOOKS:['floor','테이블 위에 놓기'],BOOKW:['floor','테이블 위에 놓기'],BOOKB:['floor','테이블 위에 놓기'],LEAF:['floor','테이블 위에 놓기'],HOSE160:['floor','바닥으로 늘어뜨리기'],HOSE120:['floor','바닥으로 늘어뜨리기'],HOSE400:['floor','바닥으로 늘어뜨리기'],
 R01:['hang','긴 관을 양쪽에서 받치기'],R02:['plinth','넓은 테두리를 낮게 받치기'],R03:['rod','원통 하부를 봉 위에 거치'],R04:['floor','넓은 원형 바닥으로 놓기'],R05:['plinth','넓은 하부 테두리를 받치기'],
 R06:['rod','원통 중심을 띄워 보기'],R07:['hang','얇은 원형판을 세로로 보이기'],R08:['rod','헤드를 눈높이에 거치'],R09:['hang','코일이 늘어지는 형태 보기'],R10:['plinth','여러 관을 한 면에서 지지'],
 R11:['floor','큰 원통 바닥으로 놓기'],R12:['floor','세로형 용기를 바닥에 놓기'],R13:['hang','호스 고리를 공중에 두기'],R14:['floor','넓은 몸체를 바닥에 놓기'],R15:['hang','넓은 판면을 매달아 보기'],
 R16:['plinth','링 하부를 낮게 받치기'],R17:['plinth','코일을 수평면에 놓기'],R18:['rod','얕은 트레이를 높여 보기'],R19:['floor','바퀴와 포크를 바닥에 놓기'],R20:['plinth','분기관을 낮게 받치기']};
const storageKey=()=>`9forest_layout_${spaceId}_v1`,LEGACY_STORAGE='nightshift_layout_v2';
const memoryLayouts=new Map();
let sequence=0,view='3d',selected=null,items=[],ducts=[],drag=null,selectionBox=null,walkState=null,settingsMode='gear';
const meshes=new Map(),spaceMeshes=[];
let toastTimer;
// The picture is drawn only while something may be changing; a still room costs next to nothing.
// wake() asks for frames for a while; one frame a second follows for whatever announced nothing.
let drawUntil=performance.now()+3000;
function wake(ms=500){drawUntil=Math.max(drawUntil,performance.now()+ms);}
for(const type of ['pointerdown','pointerup','pointercancel','click','wheel','keydown','keyup','input','change','drop','resize','focus'])window.addEventListener(type,()=>wake(),{capture:true,passive:true});
window.addEventListener('pointermove',e=>{if(e.buttons||gizmoTarget)wake(150);},{capture:true,passive:true});
document.addEventListener('visibilitychange',()=>wake());
THREE.DefaultLoadingManager.onProgress=()=>wake();
function toast(message){const el=$('#toast');el.textContent=message;el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,3000);}
const THEME_STORAGE='9forest_theme_v1';
function applyTheme(dark){document.documentElement.dataset.theme=dark?'dark':'light';const button=$('#theme-toggle');button.textContent=dark?'라이트 모드':'다크 모드';button.setAttribute('aria-pressed',String(dark));}
let savedTheme=null;try{savedTheme=localStorage.getItem(THEME_STORAGE)??localStorage.getItem('nightshift_theme_v1');}catch{}
applyTheme(savedTheme==='dark');
$('#theme-toggle').addEventListener('click',()=>{const dark=document.documentElement.dataset.theme!=='dark';applyTheme(dark);try{localStorage.setItem(THEME_STORAGE,dark?'dark':'light');}catch{}});

const renderer=new THREE.WebGLRenderer({canvas:$('#scene'),antialias:true,alpha:true,preserveDrawingBuffer:true});
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));renderer.setClearColor(0x000000,0);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.04;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
const scene=new THREE.Scene();const roomGroup=new THREE.Group(),objectGroup=new THREE.Group(),projectionGroup=new THREE.Group();scene.add(roomGroup,objectGroup,projectionGroup);
const pmrem=new THREE.PMREMGenerator(renderer),env=new RoomEnvironment();scene.environment=pmrem.fromScene(env,.06).texture;env.dispose();pmrem.dispose();scene.environmentIntensity=.28;
const ambient=new THREE.HemisphereLight(0xfff7eb,0xb1b6b4,.9);ambient.position.set(0,0,8);scene.add(ambient);
// The D-wall window is frosted in the reference photos: it gives a broad, faint
// wash of daylight rather than a hard sunbeam. Its light still casts soft object
// and mounting shadows onto the floor and adjacent walls.
const windowLight=new THREE.SpotLight(0xe6f0f7,5.5,6.5,Math.PI/2.7,.95,1.7);
windowLight.position.set(-.14,1.45,2.02);windowLight.target.position.set(2.55,1.65,.65);
windowLight.castShadow=true;windowLight.shadow.mapSize.set(1024,1024);windowLight.shadow.camera.near=.12;windowLight.shadow.camera.far=8;windowLight.shadow.normalBias=.012;windowLight.shadow.radius=6;windowLight.shadow.intensity=.24;scene.add(windowLight,windowLight.target);
// The frosted D-wall glazing is a broad, cool source rather than a sun beam.
const windowSideLights=[1.02,1.88].map(y=>{const light=new THREE.SpotLight(0xe9f1f6,2.2,5.8,Math.PI/2.55,.95,1.7);light.position.set(-.12,y,1.96);light.target.position.set(2.25,y,.7);scene.add(light,light.target);return light;});
const galleryLight=new THREE.SpotLight(0xfff8ed,2.5,4.5,Math.PI/3,.9,1.8);
galleryLight.position.set(3,4.05,2.46);galleryLight.target.position.set(3,4.4,1.2);
galleryLight.castShadow=true;galleryLight.shadow.mapSize.set(512,512);galleryLight.shadow.camera.near=.1;galleryLight.shadow.camera.far=6;galleryLight.shadow.normalBias=.014;galleryLight.shadow.radius=5;galleryLight.shadow.intensity=.25;scene.add(galleryLight,galleryLight.target);
// Match the suspended linear LEDs: two rows and the short returns near D/B.
const nightLinearLights=[
 [1.72,.65,1.72,1.35,7.5],[4.18,.65,4.18,1.35,7.5],
 [1.72,3.1,1.72,2.4,7.5],[4.18,3.1,4.18,2.4,7.5],
 [.65,1.85,1.25,1.85,4],[5.35,1.85,4.75,1.85,4]
].map(([x,y,tx,ty,power],i)=>{const light=new THREE.SpotLight(0xf9fbff,power,5.3,Math.PI/2.75,.92,1.6);light.position.set(x,y,2.59);light.target.position.set(tx,ty,.45);light.castShadow=i===1||i===2;if(light.castShadow){light.shadow.mapSize.set(512,512);light.shadow.camera.near=.1;light.shadow.camera.far=6;light.shadow.normalBias=.012;light.shadow.radius=5;light.shadow.intensity=.3;}scene.add(light,light.target);return light;});
const fill=new THREE.DirectionalLight(0xfff6e8,.42);fill.position.set(5,4,4);scene.add(fill);
const grid=new THREE.Group();scene.add(grid);
grid.visible=false;
const roomShadows=new THREE.Group();scene.add(roomShadows);
const trackRig=new TrackLighting(scene,()=>{applySpaceLighting();persist();});
const projectorRig=new ProjectorLighting(projectionGroup,()=>persist());
const indirectRig=new IndirectLighting();
// WESS: plain viewer lighting (hemisphere + fill, as in the other spaces) plus one
// sun that enters only through the window openings. Walls and the assumed ceiling
// cast its shadows, so the sunlit patches follow the glazing.
const WESS_SUN_DIRECTION=new THREE.Vector3(.18,.72,-1).normalize(),WESS_SUN_TARGET=new THREE.Vector3(4,2,0);
const wessSun=new THREE.DirectionalLight(0xfff2d9,3.2);wessSun.target.position.copy(WESS_SUN_TARGET);wessSun.position.copy(WESS_SUN_TARGET).addScaledVector(WESS_SUN_DIRECTION,-22);
wessSun.castShadow=true;wessSun.shadow.mapSize.set(2048,2048);Object.assign(wessSun.shadow.camera,{left:-11,right:11,top:9,bottom:-9,near:.1,far:50});wessSun.shadow.camera.updateProjectionMatrix();wessSun.shadow.bias=-.00008;wessSun.shadow.normalBias=.008;wessSun.shadow.radius=2;wessSun.visible=false;scene.add(wessSun,wessSun.target);
// WESS base room light, separate from the sun: soft shadowless ceiling sources over
// each room (a general work light, not the guide's fixtures) so the space reads
// evenly even away from the windows. Ambient/fill are raised for WESS below.
const WESS_BASE_LIGHT=1.4,wessRoomLights=new THREE.Group();wessRoomLights.visible=false;scene.add(wessRoomLights);
for(const [x,y] of [[1.3,1.15],[3.95,1.15],[6.6,1.15],[1.3,3.4],[3.95,3.4],[6.6,3.4],[9.1,2.9],[10.9,2.9],[12.8,2.4],[12.8,4],[9.6,.6],[8.9,-.9]]){const l=new THREE.PointLight(0xfff8f0,WESS_BASE_LIGHT,7,1.4);l.position.set(x,y,2.45);wessRoomLights.add(l);}
const sunkenRig=new SunkenLighting(scene);
const lightEditor=lightingEditor($('#lighting-panel'),trackRig);
function applySpaceLighting(){
 const wess=spaceId==='wess',simulation=isGear()&&trackRig.config.simulation;
 const nightshift=spaceId==='nightshift',sunken=isSunken();
 windowLight.visible=nightshift;galleryLight.visible=nightshift;
 for(const light of [...windowSideLights,...nightLinearLights])light.visible=nightshift;
 wessSun.visible=wess;wessRoomLights.visible=wess;
 ambient.intensity=isGear()?(simulation?8:25):.55;
 fill.intensity=isGear()?(simulation?1.2:5):.25;
 if(isGear()){ambient.color.set(0xffffff);ambient.groundColor.copy(ambient.color).multiplyScalar(.62);}else{ambient.color.set(0xfff7eb);ambient.groundColor.set(0xb1b6b4);}
 scene.environmentIntensity=isGear()?(simulation?1.2:5):.18;renderer.toneMappingExposure=isGear()?.04:wess?1.1:1.2;
 if(wess){ambient.intensity=.95;fill.intensity=.35;scene.environmentIntensity=.3;}
 sunkenRig.setActive(sunken);if(sunken){ambient.intensity=.4;fill.intensity=.18;scene.environmentIntensity=.3;renderer.toneMappingExposure=1.08;}
 indirectRig.setLighting(trackRig.config);
}
function setSettingsMode(mode){
 settingsMode=isGear()&&mode==='lighting'?'lighting':'gear';const lighting=settingsMode==='lighting';
 $('#settings-tabs').hidden=!isGear();$('#lighting-open').hidden=!isGear();$('#lighting-panel').hidden=!lighting;$('#inspector').hidden=lighting;
 $('[data-settings-mode="gear"]').textContent=isGear()?'기자재':'사물';
 $('#settings-title').textContent=lighting?'레일 조명 설정':'배치 설정';$('#settings-eyebrow').textContent=lighting?'TRACK LIGHTING':isGear()?'GEAR SETTINGS':'OBJECT SETTINGS';
 $('.right').setAttribute('aria-label',lighting?'레일 조명 설정':isGear()?'선택한 기자재 설정':'선택한 사물 설정');
 for(const b of $$('[data-settings-mode]'))b.setAttribute('aria-pressed',String(b.dataset.settingsMode===settingsMode));
 if(lighting){lightEditor.render();$('.right').scrollTop=0;}updateSelectionBox();
}

function clearGroup(group){group.traverse(o=>{o.geometry?.dispose();if(o.material){for(const m of [o.material].flat())m.dispose();}});group.clear();}
function buildRoom(){
 for(const m of roomShadows.children)if(m.userData.shadowOnly)m.material.dispose();roomShadows.clear();clearGroup(roomGroup);clearGroup(grid);spaceMeshes.length=0;
 for(const region of meta.floorRegions||[{bounds:[0,0,W,D],z:0}]){
  const [x0,y0,x1,y1]=region.bounds,z=(region.z||0)+.012;
  const line=(a,b)=>grid.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a),new THREE.Vector3(...b)]),new THREE.LineBasicMaterial({color:0x7a9280,transparent:true,opacity:.19})));
  for(let x=Math.ceil(x0*2)/2;x<=x1;x+=.5)line([x,y0,z],[x,y1,z]);
  for(let y=Math.ceil(y0*2)/2;y<=y1;y+=.5)line([x0,y,z],[x1,y,z]);
 }
 for(const m of room.meshes){
  if(!m.vertices?.length||!m.faces?.length)continue;
  let g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(m.vertices,3));g.setIndex(m.faces);const indexed=g;g=g.toNonIndexed();indexed.dispose();g.computeVertexNormals();
  const part=String(m.group||'').toLowerCase(),isFloor=part==='floor',isRoof=part==='roof',isEquipment=part==='equipment',isStructure=part==='structure',isCeiling=isRoof||m.ceilingElement||!isSunken()&&/Rafter|Eave timber|Timber ridge|Steel beam|light|spotlight|^Beam_|^Track_|^Spot_|^North_spot|^North_track/i.test(String(m.name||'')),isWindowGlass=/D obscure glass|Glass_/i.test(String(m.name||''));
  const nightLED=spaceId==='nightshift'&&/^Linear LED/.test(m.name);
  const mat=new THREE.MeshStandardMaterial({color:isWindowGlass?(spaceId==='nightshift'?'#eef1ef':'#e2edef'):m.color||'#dfded7',metalness:isSunken()&&(isStructure||isEquipment)?.35:isStructure&&!m.painted?.2:.03,roughness:isFloor?(isSunken()?.72:.98):isSunken()?.62:1,side:THREE.DoubleSide,transparent:(m.opacity??1)<1,opacity:m.opacity??1,depthWrite:(m.opacity??1)>=1,emissive:m.emissive||(nightLED?'#f7fbff':isWindowGlass?(spaceId==='nightshift'?'#e9f0ee':'#cfe7ee'):'#000000'),emissiveIntensity:m.emissive?1.3:nightLED?2.2:isWindowGlass?(spaceId==='wess'?0:.82):0});
  const mesh=new THREE.Mesh(g,mat);mesh.name=m.name;mesh.castShadow=false;mesh.receiveShadow=!isWindowGlass;
  const replacedLighting=isGear()&&/^Lighting_track|^North_track|^North_spot|^Track_stem|^Spot_head|^Spot_diffuser/.test(mesh.name);
  mesh.userData={category:part,isFloor,isRoof,isCeiling,isEquipment,isStructure,wall:roomWall(m),internalWall:!!m.internalWall,cutaway:m.cutaway,unconfirmed:m.unconfirmed,topHidden:m.topHidden,replacedLighting};roomGroup.add(mesh);spaceMeshes.push(mesh);
  // Three tests the viewing camera's layers in the shadow pass. WESS uses
  // colour/depth-silent proxies on that layer to preserve cutaway occlusion.
  if((isGear()&&(part==='wall'||isStructure||isRoof))||(spaceId==='wess'&&!isWindowGlass&&!isFloor)){const shadowMaterial=spaceId==='wess'?mat.clone():mat;if(spaceId==='wess'){shadowMaterial.colorWrite=false;shadowMaterial.depthWrite=false;shadowMaterial.shadowSide=THREE.DoubleSide;}const shadow=new THREE.Mesh(g,shadowMaterial);shadow.layers.set(spaceId==='wess'?0:1);shadow.castShadow=true;shadow.userData={...mesh.userData,shadowOnly:spaceId==='wess'};roomShadows.add(shadow);}
 }
 wallMeshes=spaceMeshes.filter(m=>m.userData.category==='wall'||/^Column/i.test(m.name));
 stationRoot=room.station?buildStation(room.station):null;
 const wess=spaceId==='wess',him=isGear();
 windowLight.position.set(...(him?[3,-1,2.45]:wess?[-.2,1.4,2.2]:[-.14,1.45,2.02]));windowLight.target.position.set(...(him?[6.3,-6,.3]:wess?[4.5,2,.2]:[2.55,1.65,.65]));windowLight.intensity=him?1.6:wess?15:5.5;windowLight.distance=him?12:wess?15:6.5;
 galleryLight.position.set(...(him?[7,-7,2.45]:wess?[8.5,1.8,2.55]:[3,4.05,2.46]));galleryLight.target.position.set(...(him?[6.4,-8.7,.4]:wess?[8.5,1.8,0]:[3,4.4,1.2]));galleryLight.intensity=him?8:wess?12:2.5;galleryLight.distance=him?14:wess?15:4.5;
 ambient.intensity=him?.7:.55;
 windowLight.shadow.camera.far=him?16:wess?16:8;galleryLight.shadow.camera.far=him?16:wess?16:6;windowLight.shadow.camera.updateProjectionMatrix();galleryLight.shadow.camera.updateProjectionMatrix();
 outlets=him?findOutlets(spaceMeshes,meta):[];
 if(him){indirectRig.setRoom([...roomShadows.children,...spaceMeshes.filter(m=>m.userData.isFloor)],meta);indirectRig.attach(roomGroup);}
 if(wess)for(const glass of spaceMeshes.filter(m=>/^Window_Glass_0[4-7]$/.test(m.name))){
  // The source OBJ models floor-height glass on the west windows; the guide photos
  // show an 0.85 m sill, so only the glazing above it admits sun.
  const b=new THREE.Box3().setFromObject(glass),sill=.85,material=new THREE.MeshBasicMaterial({colorWrite:false,depthWrite:false});material.shadowSide=THREE.DoubleSide;
  const mask=new THREE.Mesh(new THREE.BoxGeometry(.03,b.max.y-b.min.y,sill),material);mask.position.set((b.min.x+b.max.x)/2,(b.min.y+b.max.y)/2,sill/2);mask.castShadow=true;mask.name='WESS_sill_'+glass.name;mask.userData.shadowOnly=true;roomShadows.add(mask);
 }
 trackRig.setActive(him);projectorRig.setActive(him);indirectRig.setActive(him);applySpaceLighting();
 $('#roof').disabled=!spaceMeshes.some(m=>m.userData.isCeiling);$('#structure').disabled=!spaceMeshes.some(m=>m.userData.isStructure);$('#equipment').disabled=!spaceMeshes.some(m=>m.userData.isEquipment);
}

function roomWall(m){if(m.wall)return m.wall;const t=`${m.group||''} ${m.name||''}`,v=t.match(/(?:wall|door|window|opening)[_\s-]*([ABCD])(?:\b|_)/i)||t.match(/^([ABCD])(?:_wall| gable)/i);return v?.[1]?.toUpperCase()||null;}

const camera3=new THREE.PerspectiveCamera(39,1,.03,100);camera3.up.set(0,0,1);
const cameraTop=new THREE.OrthographicCamera(-4,4,4,-4,.03,100);cameraTop.up.set(0,1,0);
const cameraWalk=new THREE.PerspectiveCamera(72,1,.03,100);cameraWalk.up.set(0,0,1);
let camera=camera3,controls;
function setupControls(){controls?.dispose();controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=false;controls.autoRotate=false;controls.screenSpacePanning=true;controls.minDistance=.5;controls.maxDistance=60;controls.maxPolarAngle=Math.PI*.498;controls.enableRotate=view!=='top';controls.target.set(cx,cy,.9);controls.addEventListener('change',()=>{updateRoom();});}
function resize(){const stage=$('.stage');if(!stage.clientWidth||!stage.clientHeight)return;wake();renderer.setSize(stage.clientWidth,stage.clientHeight,false);const a=stage.clientWidth/stage.clientHeight;camera3.aspect=a;camera3.updateProjectionMatrix();cameraWalk.aspect=a;cameraWalk.updateProjectionMatrix();const span=Math.max(D,W/a)*.58;cameraTop.left=-span*a;cameraTop.right=span*a;cameraTop.top=span;cameraTop.bottom=-span;cameraTop.updateProjectionMatrix();}
new ResizeObserver(resize).observe($('.stage'));
function updateRoom(){
 const walls=$('#walls').checked,roof=$('#roof').checked,structure=$('#structure').checked,equipment=$('#equipment').checked;
 for(const m of spaceMeshes){
  const u=m.userData;let show=true;
  if(u.isCeiling&&(!roof||view==='top'))show=false;
  if(u.topHidden&&view==='top')show=false;
  if(u.isStructure&&!structure)show=false;if(u.isEquipment&&!equipment)show=false;
  if(u.replacedLighting)show=false;
  if(u.unconfirmed&&!$('#unconfirmed').checked)show=false;
  if((u.wall||u.internalWall)&&!walls)show=false;
  if(view==='3d'&&walls){
   if(u.cutaway){const {normal:n,point:p}=u.cutaway;if((camera.position.x-p[0])*n[0]+(camera.position.y-p[1])*n[1]>.08)show=false;}
   else if(u.wall){const normals={A:[0,1],B:[1,0],C:[0,-1],D:[-1,0]},edge={A:[cx,bounds.max[1]],B:[bounds.max[0],cy],C:[cx,bounds.min[1]],D:[bounds.min[0],cy]},n=normals[u.wall],p=edge[u.wall];if(n&&(camera.position.x-p[0])*n[0]+(camera.position.y-p[1])*n[1]>.08)show=false;}
  }
  m.visible=show;
  u.inReflection=!u.replacedLighting&&!(u.isStructure&&!structure)&&!(u.isEquipment&&!equipment)&&!(u.unconfirmed&&!$('#unconfirmed').checked);
 }
 for(const a of artworks)a.root?.traverse(o=>{if(o.userData.planMarker)o.visible=view==='top';});
 let shadowsChanged=false;
 for(const m of roomShadows.children){const u=m.userData,show=(!u.unconfirmed||$('#unconfirmed').checked)&&(!u.isStructure||structure);if(m.visible!==show){m.visible=show;shadowsChanged=true;}}
 if(shadowsChanged){trackRig.invalidateShadows();projectorRig.invalidateShadows();indirectRig.invalidateGeometry(true);}
}
// Mirrors always reflect the closed room: walls cut away for the viewer (or switched
// off) and the ceiling come back, and editing helpers stay out.
reflectionStage.enter=()=>{
 const undo=[],set=(o,v)=>{if(o&&o.visible!==v){o.visible=v;undo.push(o);}};
 for(const m of spaceMeshes)if(m.userData.inReflection)set(m,true);
 for(const o of [grid,selectionBox,gizmo])set(o,false);
 return ()=>{for(const o of undo)o.visible=!o.visible;};
};
function toggleUnconfirmed(){
 if(!isGear())return;
 const extra=$('#unconfirmed').checked?room.meshes.filter(m=>m.unconfirmed).map(m=>({id:m.name,bounds:[...m.bounds.min.slice(0,2),...m.bounds.max.slice(0,2)],minZ:0,maxZ:m.bounds.max[2]})):[];
 meta={...room.metadata,obstacles:[...room.metadata.obstacles,...extra]};
 for(const it of items){normalize(it);drawItem(it);}renderPlaced();renderInspector();persist();updateRoom();
}
function setView(v){
 if(v==='walk'){startWalk();return;}if(walkState)stopWalk(false);view=v;camera=v==='top'?cameraTop:camera3;setupControls();
 if(v==='top'){camera.position.set(cx,cy,25);controls.target.set(cx,cy,0);cameraTop.zoom=1;}
 else if(v==='3d'){const c=room.cameras?.['3d'];camera.position.set(...(c?.position||[9,-6.7,6.9]));controls.target.set(...(c?.target||[cx,cy,1]));camera3.fov=39;}
 else{const c=room.cameras?.[v];if(c){camera.position.set(...c.position);controls.target.set(...c.target);}else camera.position.set(cx,-1.5,1.8);camera3.fov=70;}
 camera.updateProjectionMatrix();camera.lookAt(controls.target);controls.update();resize();
 if(v==='3d'&&spaceId!=='nightshift'){
  const radius=Math.hypot(W,D,H)/2,vertical=THREE.MathUtils.degToRad(camera3.fov/2),horizontal=Math.atan(Math.tan(vertical)*camera3.aspect);
  const distance=radius/Math.sin(Math.min(vertical,horizontal))*1.08;
  camera.position.sub(controls.target).normalize().multiplyScalar(distance).add(controls.target);controls.update();
 }
 updateRoom();grid.visible=v==='top';
 const names={'3d':'입체 배치',top:'평면 배치',A:'A면 · 정면',B:'B면 · 우측',C:'C면 · 후면',D:'D면 · 좌측',...room.viewLabels};
 for(const b of $$('[data-view]')){b.setAttribute('aria-pressed',String(b.dataset.view===v));if(['A','B','C','D'].includes(b.dataset.view))b.textContent=room.viewLabels?.[b.dataset.view]||`${b.dataset.view}면`;}
 $('#stage-title').textContent=`${spaceName()} · ${names[v]}`;
 $('#stage-subtitle').textContent=isSunken()?'고천장 공장형 홀 · 16 × 13 m · 리깅 그리드 5.7 m':spaceId==='wess'?'주실 7.920 × 4.565 m · 중앙실 +30 mm':isGear()?'지하 전시장 · 13.95 × 10.75 m · 천고 2.64 m':`${W.toFixed(1)} × ${D.toFixed(1)} m · ${meta.area_m2.toFixed(2)}㎡`;
 const noun=isGear()?'기자재':'사물';$('#hint').textContent=v==='top'?`${noun} 드래그로 이동 · 휠 확대`:v==='3d'?`${noun} 드래그 · 클릭하면 화살표 표시 · 빈 공간 드래그로 회전`:`${noun} 드래그로 이동 · 빈 공간 드래그로 시점 변경`;
}

function walkPoint(path,t){if(path.length<2)return path[0];const lengths=path.slice(1).map((p,i)=>Math.hypot(p[0]-path[i][0],p[1]-path[i][1])),total=lengths.reduce((a,b)=>a+b,0);let distance=total*t;for(let i=0;i<lengths.length;i++){if(distance<=lengths[i]||i===lengths.length-1){const part=lengths[i]?clamp(distance/lengths[i],0,1):1;return [path[i][0]+(path[i+1][0]-path[i][0])*part,path[i][1]+(path[i+1][1]-path[i][1])*part]}distance-=lengths[i]}return path.at(-1);}
const walkLookMatrix=new THREE.Matrix4(),walkTarget=new THREE.Vector3(),walkRotation=new THREE.Quaternion(),walkDirection=new THREE.Vector3();
const exponentialStep=(dt,tau)=>1-Math.exp(-dt/tau);
function easeExponentialTurn(t){const sigmoid=x=>1/(1+Math.exp(-x)),start=sigmoid(-4),end=sigmoid(4);return (sigmoid(8*(t-.5))-start)/(end-start);}
function setWalkDirection(quaternion,yaw,pitch){walkDirection.set(Math.cos(yaw)*Math.cos(pitch),Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch));walkTarget.copy(cameraWalk.position).add(walkDirection);walkLookMatrix.lookAt(cameraWalk.position,walkTarget,cameraWalk.up);quaternion.setFromRotationMatrix(walkLookMatrix);}
function applyPeek(state,now,dt){const peek=state.peek;if(!peek){cameraWalk.quaternion.copy(state.autoQuaternion);return null;}if(peek.dragging){cameraWalk.quaternion.copy(peek.quaternion);return 'drag';}const elapsed=(now-peek.releasedAt)/1000;if(elapsed<.85){cameraWalk.quaternion.copy(peek.quaternion);return 'hold';}const blend=1-Math.exp(-(elapsed-.85)/.48);walkRotation.copy(peek.origin).slerp(state.autoQuaternion,blend);peek.quaternion.rotateTowards(walkRotation,THREE.MathUtils.degToRad(110)*dt);cameraWalk.quaternion.copy(peek.quaternion);if(blend>.98&&peek.quaternion.angleTo(state.autoQuaternion)<THREE.MathUtils.degToRad(1.5)){state.peek=null;cameraWalk.quaternion.copy(state.autoQuaternion);return null;}return 'return';}
function advanceWalk(dt,now=performance.now()){const state=walkState;if(!state)return;const step=state.paused||state.finished?0:dt;if(step)state.time=Math.min(state.plan.total,state.time+step);let remaining=state.time,index=0,segment=state.plan.segments[0];for(;index<state.plan.segments.length-1&&remaining>segment.duration;index++){remaining-=segment.duration;segment=state.plan.segments[index+1]}const fraction=clamp(remaining/segment.duration,0,1),position=segment.kind==='move'?walkPoint(segment.path,fraction):segment.position,headBob=segment.kind==='move'?.013*Math.sin(state.time*Math.PI*3.4)*Math.sin(Math.PI*fraction):0;cameraWalk.position.set(position[0],position[1],state.plan.eye+floorAt(meta,position[0],position[1])+headBob);
 if(segment.kind==='spin'){if(!state.spinStarted){walkDirection.set(0,0,-1).applyQuaternion(state.autoQuaternion);const horizontal=Math.hypot(walkDirection.x,walkDirection.y);state.spinYaw=horizontal>.001?Math.atan2(walkDirection.y,walkDirection.x):0;state.spinPitch=Math.atan2(walkDirection.z,horizontal);state.spinStarted=true;}const yaw=state.spinYaw+Math.PI*2*easeExponentialTurn(fraction),pitch=state.spinPitch;walkTarget.set(position[0]+Math.cos(yaw)*Math.cos(pitch),position[1]+Math.sin(yaw)*Math.cos(pitch),cameraWalk.position.z+Math.sin(pitch));walkLookMatrix.lookAt(cameraWalk.position,walkTarget,cameraWalk.up);state.autoQuaternion.setFromRotationMatrix(walkLookMatrix);}else{walkTarget.set(...segment.focus);if(segment.kind==='look'){const dx=segment.focus[0]-position[0],dy=segment.focus[1]-position[1],length=Math.hypot(dx,dy)||1,lateral=segment.scanH*Math.sin(Math.PI*2*fraction);walkTarget.x-=dy/length*lateral;walkTarget.y+=dx/length*lateral;walkTarget.z+=segment.scanV*Math.sin(Math.PI*fraction);}if(step){state.gaze.lerp(walkTarget,exponentialStep(step,segment.kind==='move'?.8:.55));walkLookMatrix.lookAt(cameraWalk.position,state.gaze,cameraWalk.up);walkRotation.setFromRotationMatrix(walkLookMatrix);const angle=state.autoQuaternion.angleTo(walkRotation),natural=angle*exponentialStep(step,.85),limit=THREE.MathUtils.degToRad(68)*step;state.autoQuaternion.rotateTowards(walkRotation,Math.min(natural,limit));}}
 const peekPhase=applyPeek(state,now,dt);
 const visited=state.plan.segments.slice(0,index).filter(s=>s.kind==='look').length+1,label=segment.id==='DUCT'?`${DW()} 설치`:artDefs.has(segment.id)?artDefs.get(segment.id).title:segment.id?byId.get(segment.id)?.title||'':'';$('#walk-step').textContent=segment.kind==='spin'?'공간 한 바퀴':state.plan.visits?`${Math.min(visited,state.plan.visits)}/${state.plan.visits} · ${label}`:'입구';$('#walk-detail').textContent=peekPhase==='drag'?'자유 시선 · 드래그 중':peekPhase==='hold'?'잠시 둘러보는 중':peekPhase==='return'?'원래 시선으로 복귀 중':state.paused?'일시정지 · 눈높이 165cm':segment.kind==='spin'?'360° 둘러보는 중':segment.kind==='move'?'이동 중 · 눈높이 165cm':state.plan.visits?`${isGear()?'기자재 확인':'사물 관람'} · 눈높이 165cm`:'눈높이 165cm';$('#walk-progress').value=state.plan.total?Math.round(state.time/state.plan.total*100):100;
 if(state.time>=state.plan.total){state.finished=true;$('#walk-step').textContent='워킹 완료';$('#walk-detail').textContent='입구부터 전체 경로를 둘러봤습니다';$('#walk-pause').hidden=true;}}
function startWalk(){
 const returnView=walkState?.returnView||view;
 if(walkState)stopWalk(false);
 const objects=[...artworks.map(a=>{const n=artNormal(a),{width}=artworkLayout(artDefs.get(a.type),a);return {id:a.type,x:a.x+n[0]*.05,y:a.y+n[1]*.05,hx:clamp(width*.5,.35,.7),hy:clamp(width*.5,.35,.7),focusZ:artFloor(a)+a.center,scanH:.17,scanV:.11,blocks:false};}),...ducts.map(d=>{const {hx,hy}=ductExtent(d);return {id:'DUCT',x:d.x,y:d.y,hx,hy,focusZ:floorAt(meta,d.x,d.y)+1.4,scanH:.17,scanV:.11,blocks:true};}),...items.filter(it=>isGear()||!deskUnder(it)).map(it=>{
  const size=displaySize(it),footprint=foot(it),bottom=baseZ(it);
  if(isMural(byId.get(it.type))){const n=SIDES[sideOf(it)].n;return {id:it.type,x:it.x+n[0]*.05,y:it.y+n[1]*.05,hx:.7,hy:.7,focusZ:bottom+size.height/2,scanH:.17,scanV:.11,blocks:false};}
  return {id:it.type,x:it.x,y:it.y,hx:footprint.hx,hy:footprint.hy,focusZ:floorAt(meta,it.x,it.y)+clamp(bottom+size.height*.55,.6,2.5),scanH:clamp(Math.max(size.width,size.depth)*.22,.05,.17),scanV:clamp(size.height*.11,.035,.11),blocks:bottom<1.9,visit:!['FOLDING','CHAIR'].includes(it.type)};
 })];
 const plan=planWalk({width:W,depth:D,door:meta.door,objects,metadata:meta});
 if(!plan.segments.length){toast(`보행 가능한 공간이 없습니다. ${isGear()?'기자재':'사물'} 간격을 넓혀 주세요.`);return;}
 if(plan.skipped)toast(`접근 경로가 없는 ${isGear()?'기자재':'사물'} ${plan.skipped}${isGear()?'개':'점'}는 워킹에서 제외했습니다`);
 const firstFocus=plan.segments.find(s=>s.focus)?.focus||[cx,cy,plan.eye];
 const roof=$('#roof'),walls=$('#walls');
 walkState={plan,returnView,visibility:{roof:roof.checked,walls:walls.checked,roofDisabled:roof.disabled,wallsDisabled:walls.disabled},time:0,paused:false,finished:false,spinStarted:false,gaze:new THREE.Vector3(...firstFocus),autoQuaternion:new THREE.Quaternion(),pointer:null,peek:null};
 roof.checked=true;walls.checked=true;roof.disabled=true;walls.disabled=true;
 view='walk';camera=cameraWalk;controls.enabled=false;grid.visible=false;
 cameraWalk.position.set(plan.start[0],plan.start[1],plan.eye+floorAt(meta,...plan.start));cameraWalk.lookAt(new THREE.Vector3(...firstFocus));walkState.autoQuaternion.copy(cameraWalk.quaternion);
 if(selectionBox)selectionBox.visible=false;
 $('.stage').dataset.walk='true';$('#walk-panel').hidden=false;$('#walk-pause').hidden=false;$('#walk-pause').textContent='일시정지';$('#walk-start').textContent='다시 시작';$('#walk-start').setAttribute('aria-pressed','true');
 for(const b of $$('[data-view]'))b.setAttribute('aria-pressed','false');
 $('#stage-title').textContent='워킹 시뮬레이션';$('#stage-subtitle').textContent=`165cm 시점 · 입구 → ${isGear()?'기자재':'사물'} ${plan.visits}${isGear()?'개':'점'} → 360°`;$('#hint').textContent='장면을 드래그해 잠시 둘러보기 · 놓으면 원래 시선으로 복귀';
 resize();advanceWalk(0);updateRoom();
}
function stopWalk(restore=true){if(!walkState)return;const state=walkState;if(state.pointer&&renderer.domElement.hasPointerCapture(state.pointer.id))renderer.domElement.releasePointerCapture(state.pointer.id);walkState=null;const roof=$('#roof'),walls=$('#walls');roof.checked=state.visibility.roof;walls.checked=state.visibility.walls;roof.disabled=state.visibility.roofDisabled;walls.disabled=state.visibility.wallsDisabled;$('.stage').dataset.walk='false';$('#walk-panel').hidden=true;$('#walk-start').textContent='워킹 시뮬레이션';$('#walk-start').setAttribute('aria-pressed','false');updateSelectionBox();if(restore)setView(state.returnView);}

function modelFor(type){if(meshes.has(type))return meshes.get(type).clone(true);const o=byId.get(type),root=isGear()?gearModel(type):o.model==='canvas'?buildCanvas(o):o.model==='fold'?buildFold(o):o.model==='hubcap'?buildHubcap(o):isPrint(o)?buildPrints(o):isHose(o)?buildHoseEnd(o):o.model==='sinkstand'?buildSinkStand():o.model==='ventpipe'?buildVentPipe(input.objects.find(r=>r.id==='R03')):o.kind==='trestle'?trestleTable():o.furniture?tableModel(o.dimensions_m.width,o.dimensions_m.depth,o.dimensions_m.height):new THREE.Group();for(const m of o.meshes||[]){let g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(m.vertices,3));g.setIndex(m.faces);if(m.flat)g=g.toNonIndexed();g.computeVertexNormals();const mat=new THREE.MeshStandardMaterial({color:m.color||'#9a9f98',metalness:m.metalness??.4,roughness:m.roughness??.6,side:THREE.DoubleSide,flatShading:!!m.flat});const mesh=new THREE.Mesh(g,mat);mesh.name=m.name||'';mesh.castShadow=true;mesh.receiveShadow=true;root.add(mesh);}meshes.set(type,root);return root.clone(true);}
const hullOf=o=>{const s=o.dimensions_m;return o.model==='cta'?CTA_OUTLINE.flatMap(([x,y])=>[-1,1].map(k=>[x,y,k*s.height/2])):o.model==='fold'?FOLD_HULL:o.model==='hubcap'?HUBCAP_HULL:o.model==='sinkstand'?SINK_HULL:o.model==='ventpipe'?VENT_HULL:null;};
// Timber legs depend on the shape and tilt only, so the last plan per type is kept while dragging.
const legPlans=new Map(),surfaces=new Map();
function surfaceOf(type){
 if(surfaces.has(type))return surfaces.get(type);
 const o=byId.get(type),hull=hullOf(o),seen=new Map();let list=hull?.map(p=>new THREE.Vector3(...p));
 if(!list){const model=modelFor(type),v=new THREE.Vector3();model.updateMatrixWorld(true);model.traverse(m=>{const p=m.isMesh&&m.geometry.attributes.position;if(!p)return;for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld);v.z-=o.dimensions_m.height/2;seen.set([v.x,v.y,v.z].map(n=>Math.round(n*500)).join(),v.clone());}});list=[...seen.values()];}
 surfaces.set(type,list);return list;
}
function legPlan(item){
 const key=item.tiltX+','+item.tiltY,old=legPlans.get(item.type);if(old?.key===key)return old.plan;
 const {quaternion}=orientation({...item,rotation:0}),turn=p=>p.clone().applyQuaternion(quaternion),plan=planLegs(surfaceOf(item.type).map(turn),byId.get(item.type).model==='fold'?FOLD_FEET.map(p=>turn(new THREE.Vector3(...p))):[]);
 legPlans.set(item.type,{key,plan});return plan;
}
function orientation(item){const o=byId.get(item.type),s=o.dimensions_m,base=item.type==='R07'&&(item.mode==='hang'||item.mode==='free')?90:isHose(o)&&item.mode==='free'?-90:0,euler=new THREE.Euler((item.tiltX+base)*Math.PI/180,item.tiltY*Math.PI/180,item.rotation*Math.PI/180,'ZYX'),quaternion=new THREE.Quaternion().setFromEuler(euler),box=new THREE.Box3().makeEmpty();for(const x of [-s.width/2,s.width/2])for(const y of [-s.depth/2,s.depth/2])for(const z of [-s.height/2,s.height/2])box.expandByPoint(new THREE.Vector3(x,y,z).applyQuaternion(quaternion));let low=box.min.z,high=box.max.z;const hull=hullOf(o);if(hull){const zs=hull.map(p=>new THREE.Vector3(...p).applyQuaternion(quaternion).z);low=Math.min(...zs);high=Math.max(...zs);}return {quaternion,low,size:{width:box.max.x-box.min.x,depth:box.max.y-box.min.y,height:high-low}};}
function displaySize(item){return orientation(item).size;}
function foot(item){const s=displaySize(item);return item.type==='K8'&&item.mode==='stand'?{hx:.37,hy:.37}:item.mode==='legs'?(l=>({hx:Math.max(l.hx,s.width/2),hy:Math.max(l.hy,s.depth/2)}))(legExtent(legPlan(item),item.rotation)):{hx:s.width/2,hy:s.depth/2};}
function signedAngle(value){const n=Number(value);return Number.isFinite(n)?((n+180)%360+360)%360-180:0;}
function normalize(item){
 const o=byId.get(item.type);if(!o)return null;
 item.mode=isGear()?(item.type==='K8'&&item.mode==='stand'?'stand':'floor'):(modesOf(o).includes(item.mode)&&item.mode!=='stand'?item.mode:RECS[item.type]?.[0]||'floor');item.rotation=Number.isFinite(+item.rotation)?((+item.rotation%360)+360)%360:0;item.tiltX=isGear()?0:signedAngle(item.tiltX);item.tiltY=isGear()?0:signedAngle(item.tiltY);
 // Furniture stays on the floor. Desks turn only about Z; the CTA artwork on any axis.
 if(onFloorOnly(o)){item.mode='floor';if(!o.model){item.tiltX=0;item.tiltY=0;}}
 if(isMural(o)){
  const d=o.dimensions_m,s=muralSpot(Number.isFinite(+item.x)?+item.x:cx,Number.isFinite(+item.y)?+item.y:cy,W,D,d.width);
  item.x=s.x;item.y=s.y;item.rotation=s.rotation;item.tiltX=item.tiltY=0;delete item.plinth;item.height=round(clamp(Number.isFinite(+item.height)?+item.height:.5,.02,eave-d.height));return item;
 }
 const size=displaySize(item),{hx,hy}=foot(item),supportPad=item.mode==='plinth'?.07:0;
 const x=Number.isFinite(+item.x)?+item.x:cx,y=Number.isFinite(+item.y)?+item.y:cy;
 // A canvas may touch the wall; other objects keep 4 cm clear.
 const lowest=isGear()?.75:minHeight(item),wanted=item.mode==='free'&&Number.isFinite(+item.height)?+item.height:Number(item.height)||1.15;
 const preliminaryMax=Math.max(.30,roofZ(y)-floorAt(meta,x,y)-size.height-.20);
 item.height=round(clamp(wanted,lowest,preliminaryMax));
 const bottom=baseZ(item);
 // Include plinths/rods down to the floor and hanging wires up to the ceiling.
 const vertical={bottom:item.mode==='hang'||item.mode==='free'?bottom:0,top:item.mode==='hang'?roofZ(y)-floorAt(meta,x,y)-.07:bottom+size.height};
 const fit=fitPlacement(meta,x,y,hx+supportPad,hy+supportPad,vertical,o.free?.002:.04);if(!fit)return null;
 item.x=fit.x;item.y=fit.y;
 const max=Math.max(.30,roofZ(item.y)-floorAt(meta,item.x,item.y)-size.height-.20);
 item.height=round(clamp(wanted,lowest,max));
 if(item.mode==='plinth')item.plinth=round(clamp(Number(item.plinth)||PLINTH.def,PLINTH.min,Math.min(PLINTH.max,roofZ(item.y)-floorAt(meta,item.x,item.y)-size.height-.2)));else delete item.plinth;
 return item;
}
const shadowPixels=new Uint8Array(64*64*4);
for(let y=0;y<64;y++)for(let x=0;x<64;x++){const i=(y*64+x)*4,r=Math.hypot((x+.5)/32-1,(y+.5)/32-1),a=Math.max(0,1-r);shadowPixels[i]=31;shadowPixels[i+1]=37;shadowPixels[i+2]=35;shadowPixels[i+3]=Math.round(255*a*a*(3-2*a));}
const contactShadowTexture=new THREE.DataTexture(shadowPixels,64,64,THREE.RGBAFormat);contactShadowTexture.needsUpdate=true;contactShadowTexture.magFilter=THREE.LinearFilter;
// Things that stand on a table when their centre is over its top: the console (MIXER) on
// Space Him's desks, books and leaflets on Night Shift's trestle table (itself drawn 12 mm up).
function tableTop(d){
 if(isGear())return ['DESK','STREAM_DESK'].includes(d.type)?{...byId.get(d.type).dimensions_m,top:.7525}:null;
 return d.type==='T3'?{width:TRESTLE.length,depth:TRESTLE.depth,top:.012+TRESTLE.legs+TRESTLE.top+.0005}:null;
}
function deskUnder(it){
 if(isGear()?it.type!=='MIXER':it.mode!=='floor'||!isPrint(byId.get(it.type)))return null;
 return items.find(d=>{const s=d!==it&&tableTop(d);if(!s)return false;const r=d.rotation*Math.PI/180,dx=it.x-d.x,dy=it.y-d.y,lx=dx*Math.cos(r)+dy*Math.sin(r),ly=-dx*Math.sin(r)+dy*Math.cos(r);return Math.abs(lx)<s.width/2&&Math.abs(ly)<s.depth/2;})||null;
}
// A console standing on a desk travels with it: remember its desk-local pose
// before the desk moves, then put it back on the same spot afterwards.
function ridersOf(d){
 if(!tableTop(d))return [];
 const r=d.rotation*Math.PI/180;
 return items.filter(it=>deskUnder(it)===d).map(it=>{const dx=it.x-d.x,dy=it.y-d.y;return {it,lx:dx*Math.cos(r)+dy*Math.sin(r),ly:-dx*Math.sin(r)+dy*Math.cos(r),rot:it.rotation-d.rotation};});
}
function carry(d,riders){
 const r=d.rotation*Math.PI/180;
 for(const {it,lx,ly,rot} of riders){it.x=d.x+lx*Math.cos(r)-ly*Math.sin(r);it.y=d.y+lx*Math.sin(r)+ly*Math.cos(r);it.rotation=((d.rotation+rot)%360+360)%360;normalize(it);drawItem(it);}
}
// Plinth height (top of the plinth = object bottom); the 위아래 arrow raises floor objects onto one.
const PLINTH={min:.05,def:.18,max:1.2};
function baseZ(it){const desk=deskUnder(it);return desk?tableTop(desk).top:it.mode==='floor'?.012:it.mode==='plinth'?(it.plinth??PLINTH.def):it.height;}
function fixture(item,s){const w=s.width,d=s.depth,group=new THREE.Group(),mode=item.mode,z=baseZ(item);
const dark=new THREE.MeshStandardMaterial({color:'#3d4e46',metalness:.63,roughness:.52}),soft=new THREE.MeshStandardMaterial({color:'#687668',metalness:.2,roughness:.72});
const put=(g,m,x,y,z0)=>{const mesh=new THREE.Mesh(g,m);mesh.position.set(x,y,z0);if(g.type==='CylinderGeometry')mesh.rotation.x=Math.PI/2;mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);return mesh;};
const lift=mode==='hang'?.65:mode==='rod'?.35:.28,shadow=new THREE.Mesh(new THREE.PlaneGeometry(Math.max(.45,w+lift),Math.max(.45,d+lift)),new THREE.MeshBasicMaterial({map:contactShadowTexture,transparent:true,depthWrite:false,opacity:mode==='hang'?.13:mode==='rod'?.19:.23}));
shadow.position.set(mode==='hang'?.15:.035,.035,.006);if(!isGear()&&deskUnder(item)){shadow.position.set(.004,.004,z+.0006);shadow.scale.set((w+.05)/Math.max(.45,w+lift),(d+.05)/Math.max(.45,d+lift),1);}shadow.renderOrder=1;shadow.raycast=()=>{};if(mode!=='free')group.add(shadow);else{shadow.geometry.dispose();shadow.material.dispose();}
if(isGear()&&['K8','MIXER','PROJECTOR','CAMERA'].includes(item.type)){const ring=new THREE.Mesh(new THREE.RingGeometry(item.type==='K8'?.32:.23,item.type==='K8'?.35:.26,40),new THREE.MeshBasicMaterial({color:item.type==='PROJECTOR'?0x81c8df:item.type==='MIXER'?0x93c9a4:0xe4ae78,transparent:true,opacity:.9,side:THREE.DoubleSide,depthWrite:false}));ring.position.z=z+.002;ring.renderOrder=2;ring.userData.viewerOnly=true;group.add(ring);}
if(mode==='plinth'){const ph=Math.max(.01,z-.04);put(new THREE.BoxGeometry(w+.10,d+.10,ph),soft,0,0,ph/2+.01);put(new THREE.BoxGeometry(w+.14,d+.14,.018),dark,0,0,.014);}
if(mode==='legs')group.add(buildLegs(legPlan(item),z-orientation(item).low,item.rotation));
if(mode==='rod'){const r=clamp(Math.max(w,d)*.25,.11,.25);put(new THREE.CylinderGeometry(r,r,.035,40),dark,0,0,.018);put(new THREE.CylinderGeometry(.015,.015,Math.max(.02,z-.035),16),dark,0,0,z/2+.015);put(new THREE.CylinderGeometry(clamp(Math.min(w,d)*.25,.08,.17),clamp(Math.min(w,d)*.25,.08,.17),.025,40),soft,0,0,z-.014);}
if(mode==='stand'){put(new THREE.CylinderGeometry(.0175,.0175,Math.max(.05,z-.18),12),dark,0,0,z/2+.09);put(new THREE.CylinderGeometry(.025,.025,.12,12),soft,0,0,z-.30);for(const a of [0,2*Math.PI/3,4*Math.PI/3]){const end=new THREE.Vector3(Math.cos(a)*.32,Math.sin(a)*.32,.03),start=new THREE.Vector3(0,0,.52),dir=end.clone().sub(start),leg=put(new THREE.CylinderGeometry(.014,.017,dir.length(),10),dark,(end.x+start.x)/2,(end.y+start.y)/2,(end.z+start.z)/2);leg.rotation.setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize()));}}
if(mode==='hang'){const top=z+s.height,anchor=roofZ(item.y)-floorAt(meta,item.x,item.y)-.07,span=w>.65?clamp(w*.25,.15,.38):0,lines=span?[-span,span]:[0];for(const x of lines){const h=Math.max(.03,anchor-top);put(new THREE.CylinderGeometry(.0035,.0035,h,8),dark,x,0,top+h/2);put(new THREE.SphereGeometry(.018,10,8),dark,x,0,anchor);}}
return {group,bottom:z};}
// Power lines (Space Him tech rider): rebuilt whenever gear moves.
let outlets=[],powerGroup=null,powerRoutes=[],signalGroup=null,signalRoutes=[],labelSite={};
function updatePower(){
 disposePower(powerGroup);disposePower(signalGroup);powerGroup=signalGroup=null;powerRoutes=signalRoutes=[];if(!isGear())return;
 const consumers=items.filter(it=>byId.get(it.type)?.power).map(it=>({uid:it.uid,title:byId.get(it.type).title,tag:byId.get(it.type).power.tag,depth:byId.get(it.type).dimensions_m.depth,x:it.x,y:it.y,rotation:it.rotation,sockets:byId.get(it.type).power.sockets}));
 // Labels read from the audience, which looks the way the projector points.
 {const proj=items.find(it=>it.type==='PROJECTOR'),r=(proj?proj.rotation:180)*Math.PI/180;setLabelReadDirection([-Math.sin(r),Math.cos(r)]);}
 powerRoutes=planPower(outlets,consumers,meta);
 const seats=items.filter(it=>it.type==='FOLDING').map(it=>[it.x,it.y]);
 signalRoutes=planSignals(signalLinks(),meta,seats);
 // Power and signal cables that share a path are laid side by side.
 {const all=spreadLanes([...powerRoutes,...signalRoutes],meta,seats);powerRoutes=all.slice(0,powerRoutes.length);signalRoutes=all.slice(powerRoutes.length);}
 powerGroup=buildPower(powerRoutes,outlets);powerGroup.visible=$('#power-lines').checked;scene.add(powerGroup);
 signalGroup=buildSignals(signalRoutes);syncLineToggles();scene.add(signalGroup);
 labelSite={gear:items.map(it=>[it.x,it.y,{FOLDING:.2,CHAIR:.25,DESK:.6,STREAM_DESK:.5,K8:.3,MIXER:.1,GUITAR:.25,CAMERA:.25}[it.type]??.2]),inside:(x,y)=>canPlace(meta,x,y,0,0,.005)};resetLabelLayout();
}
// Audio wiring (XLR): console → each K8, presentation laptop sound out → console;
// plus the video lines below.
// Speaker sides are named as the audience sees them facing the image: the
// audience looks the way the projector points, so its left is that heading
// turned 90° anticlockwise (south-wall image: east = left).
// Desk-local point (x right, y away from the user) to world coordinates.
const local=(it,lx,ly,z)=>{const r=it.rotation*Math.PI/180;return [it.x+lx*Math.cos(r)-ly*Math.sin(r),it.y+lx*Math.sin(r)+ly*Math.cos(r),z];};
function signalLinks(){
 const consoleIt=items.find(it=>it.type==='MIXER');if(!consoleIt)return [];
 const desk=consoleIt&&{title:'콘솔',point:[consoleIt.x,consoleIt.y,baseZ(consoleIt)+.11]},links=[];
 const proj=items.find(it=>it.type==='PROJECTOR'),r=(proj?proj.rotation:180)*Math.PI/180,left=[-Math.cos(r),-Math.sin(r)];
 const speakers=items.filter(it=>it.type==='K8').sort((a,b)=>(b.x*left[0]+b.y*left[1])-(a.x*left[0]+a.y*left[1]));
 speakers.forEach((it,i)=>links.push({kind:'XLR',from:desk,to:{title:speakers.length===2?`스피커 ${i?'우':'좌'}`:`스피커 ${i+1}`,point:[it.x,it.y,it.mode==='stand'?it.height:.25]}}));
 for(const d of items.filter(it=>it.type==='DESK')){const r=d.rotation*Math.PI/180;links.push({kind:'XLR',from:{title:'발표 노트북',point:local(d,.25,.07,.76)},to:desk});}
 // Guitar output → console over an instrument cable (TS), also an audio line.
 for(const g of items.filter(it=>it.type==='GUITAR'))links.push({kind:'TS',from:{title:'기타',point:local(g,.11,.1,.15)},to:desk});
 return fanOut([...links,...videoLinks()]);
}
// Several cables at one device get their own plug, .1 m apart along the device.
function fanOut(links){
 const ends=new Map();for(const l of links)for(const side of ['from','to']){const p=l[side],k=p.point.map(v=>v.toFixed(2)).join();if(!ends.has(k))ends.set(k,[]);ends.get(k).push([l,side]);}
 for(const list of ends.values())if(list.length>1){
  const [x,y]=list[0][0][list[0][1]].point,host=items.filter(it=>['MIXER','DESK','STREAM_DESK'].includes(it.type)).sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0],r=(host?.rotation||0)*Math.PI/180;
  list.forEach(([l,side],i)=>{const o=(i-(list.length-1)/2)*.1,e=l[side];l[side]={...e,point:[e.point[0]+Math.cos(r)*o,e.point[1]+Math.sin(r)*o,e.point[2]]};});
 }
 return links;
}
// Video: stream camera → streaming laptop (HDMI); presentation laptop → projector (HDMI).
function videoLinks(){
 const links=[],stream=items.find(it=>it.type==='STREAM_DESK'),projector=items.find(it=>it.type==='PROJECTOR');
 if(stream)for(const cam of items.filter(it=>it.type==='CAMERA'))links.push({kind:'HDMI',from:{title:'송출 카메라',point:local(cam,0,-.05,1.38)},to:{title:'컨트롤 노트북',point:local(stream,-.28,.07,.76)}});
 if(projector)for(const d of items.filter(it=>it.type==='DESK'))links.push({kind:'HDMI',from:{title:'발표 노트북',point:local(d,.25,.07,.76)},to:{title:'프로젝터',point:[projector.x,projector.y,.12]}});
 return links;
}
function powerNote(it){const r=powerRoutes.find(r=>r.consumer.uid===it.uid);return r?`전원: ${r.outlet.label}에서 바닥 케이블 약 ${Math.ceil(r.length*2)/2} m · ${r.consumer.sockets}구 멀티탭`:'전원: 연결할 수 있는 벽 콘센트 경로가 없습니다.';}
function updateProjections(){
 if(isGear()){projectorRig.sync(items,meta,floorAt);indirectRig.setDynamic(objectGroup);}
 // Outside Space Him this only removes its power/signal lines (updatePower returns early).
 updatePower();
}
// Corrugated ducts: the first duct of a size joins the first piece with that hole, and so on.
function hoseHost(it){const o=byId.get(it.type);return items.filter(x=>x.type===o.host)[items.filter(x=>x.type===it.type).indexOf(it)]||null;}
function holesOf(host,mouth=null){
 const {at,dir,front,depth}=HOLES[host.type],model=host.model.children[0];host.root.updateMatrixWorld(true);
 const out=dir.clone().transformDirection(model.matrixWorld),list=[{at:model.localToWorld(at.clone()),dir:out}];
 if(front){const p=model.localToWorld(front.clone()),d=out.clone().negate();list.push({at:p,dir:d});if(mouth&&mouth.clone().sub(p).dot(d)>depth)list.reverse();}
 return list;
}
function hoseNote(it){const o=byId.get(it.type),host=hoseHost(it),name=esc(input.furniture.find(f=>f.id===o.host).title);return `${host?`${name}에 연결됨`:`연결할 ${name} 없음 · 바닥에 놓인 관으로 표시`} · ${it.hose?`관 길이 약 ${it.hose.userData.length.toFixed(1)} m${it.hose.userData.hit>.03?' · 지나갈 틈이 좁아 일부 겹칩니다':''}`:'관 계산 중'}`;}
function clearHose(it){if(!it.hose)return;it.hose.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});it.hose.removeFromParent();it.hose=null;}
// Surface samples of everything a duct must go round, kept until the thing is drawn anew.
const samples=new WeakMap();let builtSamples=null;
function roomSamples(){
 const list=[];
 for(const it of items){if(!it.root||isHose(byId.get(it.type)))continue;if(!samples.has(it.root))samples.set(it.root,sampleSurface(it.root));for(const p of samples.get(it.root))list.push(p);}
 if(builtSamples?.meta!==meta){const points=[],G=.05;for(const o of meta.obstacles||[]){const [x0,y0,x1,y1]=o.bounds,z0=o.minZ??0,z1=Math.min(o.maxZ??2.6,2.8),n=(a,b)=>Math.max(1,Math.ceil((b-a)/G));const nx=n(x0,x1),ny=n(y0,y1),nz=n(z0,z1);for(let i=0;i<=nx;i++)for(let j=0;j<=ny;j++)for(let k=0;k<=nz;k++)if(!i||!j||!k||i===nx||j===ny||k===nz)points.push([x0+(x1-x0)*i/nx,y0+(y1-y0)*j/ny,z0+(z1-z0)*k/nz]);}builtSamples={meta,points};}
 for(const p of builtSamples.points)list.push(p);return list;
}
function drawHose(it){
 clearHose(it);const o=byId.get(it.type),host=hoseHost(it),floor=floorAt(meta,it.x,it.y),d=o.dimensions_m,R=d.width/2;
 it.root.updateMatrixWorld(true);const model=it.model.children[0],mouth=model.localToWorld(new THREE.Vector3(0,-d.depth/2,R)),out=new THREE.Vector3(0,-1,0).transformDirection(model.matrixWorld);
 const near=[[1,0,W-it.x],[-1,0,it.x],[0,1,D-it.y],[0,-1,it.y]].sort((a,b)=>a[2]-b[2])[0],wall=it.mode==='free'&&near[2]<R+.03?near.slice(0,2):null;
 it.hose=buildHose(o,host?.model?holesOf(host,mouth):null,mouth,out,{ground:(x,y)=>floorAt(meta,x,y)+.004,bounds:[0,0,W,D],floor,ceiling:floor+2.6,wall,points:roomSamples()});it.hose.position.copy(it.root.position).negate();it.root.add(it.hose);
}
// Ducts are drawn once per frame at most; when some other thing moves, shortly after it rests.
const dueHoses=new Set();let hoseTimer=0;
function drawHoses(type){for(const it of items)if(it.root&&isHose(byId.get(it.type))&&(!type||byId.get(it.type).host===type))dueHoses.add(it);}
function flushHoses(){if(!dueHoses.size)return;wake();const list=[...dueHoses];dueHoses.clear();for(const it of list)if(items.includes(it)&&it.root)drawHose(it);trackRig.invalidateShadows();const line=$('#hose-note'),it=selectedItem();if(line&&it&&isHose(byId.get(it.type)))line.textContent=hoseNote(it);}
function settleHoses(){clearTimeout(hoseTimer);hoseTimer=setTimeout(()=>drawHoses(),160);}
// A clear spot for the mouth of a new duct, in front of its hole or as near to that as it fits.
function hoseSpot(o){
 const host=items.filter(x=>x.type===o.host)[items.filter(x=>x.type===o.id).length];if(!host?.model)return null;
 const [{at,dir}]=holesOf(host),r=host.rotation*Math.PI/180,flat=Math.hypot(dir.x,dir.y)>.3?Math.atan2(dir.y,dir.x):r,R=o.dimensions_m.width/2;let spare=null;
 for(const far of [.75+R,.55+R,1.1+R])for(const turn of [0,30,-30,60,-60,90,-90,120,-120,150,-150]){
  const a=flat+turn*Math.PI/180,x=at.x+Math.cos(a)*far,y=at.y+Math.sin(a)*far;if(x<R+.05||y<R+.05||x>W-R-.05||y>D-R-.05)continue;
  const spot={x,y,rotation:round(((a*180/Math.PI+90)%360+360)%360)};if(!occupied({type:o.id,mode:'floor',tiltX:0,tiltY:0,...spot}))return spot;spare??=spot;
 }
 return spare;
}
// Parts of one Night Shift wall: panels between its openings, and its pier. The gable above the eaves is left out.
const wallBoxes=side=>spaceMeshes.filter(m=>m.userData.category===`wall_${side.toLowerCase()}`&&!/infill/.test(m.name)).map(m=>new THREE.Box3().setFromObject(m));
function muralFor(item){const o=byId.get(item.type),d=o.dimensions_m,side=sideOf(item);disposeMural(item.piece);return item.piece=buildMural(o,muralCells({side,x:item.x,y:item.y},item.height,d.width,d.height,wallBoxes(side)));}
function drawItem(item){if(walkState)stopWalk();if(item.root){const oldFixture=item.root.children[0];oldFixture?.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});clearHose(item);objectGroup.remove(item.root);}item.root=new THREE.Group();item.root.name=item.uid;item.root.userData.uid=item.uid;const {quaternion,size,low}=orientation(item),f=fixture(item,size),pivot=new THREE.Group(),model=byId.get(item.type).model==='cta'?(item.piece??=buildCta(byId.get(item.type))):isMural(byId.get(item.type))?muralFor(item):modelFor(item.type);if(isGear())model.traverse(o=>{if(o.isMesh)o.castShadow=item.type!=='K8'||/K8_Moulded|K8_Dark_acoustic_cloth/.test(o.name);});model.position.z=-byId.get(item.type).dimensions_m.height/2;pivot.quaternion.copy(quaternion);pivot.position.z=f.bottom-low;pivot.add(model);item.model=pivot;item.root.add(f.group,pivot);item.root.position.set(item.x,item.y,floorAt(meta,item.x,item.y));objectGroup.add(item.root);item.hose=null;if(isHose(byId.get(item.type)))dueHoses.add(item);else if(spaceId==='nightshift'){if(HOLES[item.type])drawHoses(item.type);settleHoses();}if(selected===item.uid)updateSelectionBox();updateProjections();trackRig.invalidateShadows();}
function updateSelectionBox(){if(walkState||settingsMode==='lighting'){if(selectionBox)selectionBox.visible=false;return;}const duct=selectedDuct(),art=selectedArtwork(),it=items.find(x=>x.uid===selected)||(art&&{root:art.root,model:art.root})||(duct&&{root:duct.root,model:duct.root.children[0]})||(selected===STATION_UID&&station?.enabled&&stationRoot&&{root:stationRoot,model:stationRoot});if(!it){if(selectionBox)selectionBox.visible=false;return;}it.root.updateMatrixWorld(true);if(!selectionBox){selectionBox=new THREE.BoxHelper(it.model,0xa45b37);selectionBox.material.transparent=true;selectionBox.material.opacity=.62;selectionBox.material.depthTest=false;selectionBox.renderOrder=50;scene.add(selectionBox);}else{selectionBox.visible=true;selectionBox.setFromObject(it.model);}}
function syncItem(item,riders=ridersOf(item)){if(walkState)stopWalk();if(!normalize(item)){toast(isGear()?"기자재가 공간에 들어가지 않습니다":"사물이 공간에 들어가지 않습니다");return;}drawItem(item);carry(item,riders);if(selected===item.uid){renderInspector();renderPlaced();}persist();}
function serializeLayout(){return {title:`9FOREST · ${spaceName()} 공간 배치`,version:isGear()?17:4,space_id:spaceId,...(spaceId==='nightshift'?{prints:1}:{}),...(isGear()?{lighting:trackRig.toJSON()}:{}),room_m:{width:W,depth:D,height:H},...(hasDucts()?{ducts:ducts.map(serializeDuct)}:{}),...(hasArtworks()?{artworks:artworks.map(serializeArtwork)}:{}),...(!isGear()&&randomState.seed?{random:{...randomState}}:{}),...(station?{station:{enabled:station.enabled,x:round(station.x),y:round(station.y),rotation:round(station.rotation)}}:{}),items:items.map(({uid,type,mode,x,y,height,plinth,rotation,tiltX,tiltY})=>({type,mode,x,y,height,...(mode==='plinth'?{plinth}:{}),rotation,tiltX,tiltY,...(type==='PROJECTOR'?{projection:projectorRig.settings(uid)}:{})}))};}
let saveWarned=false;
function persist(){wake();const layout=serializeLayout();memoryLayouts.set(spaceId,layout);try{localStorage.setItem(storageKey(),JSON.stringify(layout));localStorage.setItem('9forest_active_space_v1',spaceId);}catch{if(!saveWarned){saveWarned=true;setTimeout(()=>toast('이 브라우저가 자동 저장을 막고 있습니다. 배치 저장으로 파일을 남겨 주세요'),0);}}}
// Ask the browser not to clear saved layouts when it frees up space.
addEventListener('pointerdown',()=>{navigator.storage?.persist?.().catch(()=>{});},{once:true});
function recommended(type){return byId.get(type)?.recommend||(isGear()?GEAR_RECS:RECS)[type]||['floor',''];}
function defaultPosition(index,type){if(isGear()){const count=items.filter(i=>i.type===type).length;return type==='K8'?(count%2?[SPEAKERS[1].x,SPEAKERS[1].y]:[SPEAKERS[0].x,SPEAKERS[0].y]):type==='PROJECTOR'?[PROJECTOR.x,PROJECTOR.y]:EVENT_SETUP.some(it=>it.type===type)?(()=>{const list=EVENT_SETUP.filter(it=>it.type===type),it=list[count%list.length];return [it.x+(count>=list.length?.4:0),it.y];})():type==='MIXER'?[CONSOLE.x,CONSOLE.y]:type==='GUITAR'?[GUITAR.x,GUITAR.y]:[10.2,-6.3];}const spots=isSunken()?[[1,-1],[3,-1],[5,-1],[7,-1],[1,-2.5],[3,-2.5],[5,-2.5],[7,-2.5],[1,-4],[3,-4],[5,-4],[7,-4]]:spaceId==='wess'?[[1.6,1],[3.4,1],[5.4,1],[7,1.3],[1.6,3.4],[3.4,3.5],[5.9,3.5],[9.5,2.8],[13.3,3.6]]:[[1.05,1.06],[2.55,1.03],[4.2,1.05],[1.15,3.08],[2.7,3.05],[4.3,3.05],[1.8,2],[3.75,2]];return spots[index%spots.length];}
// First clear place along the table for a new book or leaflet set; its middle if it is full.
function tableSpot(o){
 const table=items.find(d=>tableTop(d));if(!table)return null;
 const {width,depth}=o.dimensions_m,reach=Math.max(0,tableTop(table).width/2-width/2-.02),on=ridersOf(table);
 for(let lx=-reach;lx<=reach+1e-9;lx+=.02)if(on.every(({it,lx:x})=>Math.abs(x-lx)>(byId.get(it.type).dimensions_m.width+width)/2+.01))return local(table,lx,0,0);
 return [table.x,table.y];
}
function addItem(type,from=null){if(walkState)stopWalk();const o=byId.get(type);if(!o)return;if(items.length>=100){toast('한 공간에 최대 100개까지 배치할 수 있습니다');return;}const spot=!from&&isHose(o)?hoseSpot(o):null,[x,y]=from?(isPrint(o)?[from.x+.13,from.y]:[from.x+.3,from.y+.3]):isPrint(o)&&tableSpot(o)||spot&&[spot.x,spot.y]||(o.start?[o.start.x,o.start.y]:defaultPosition(items.length,type)),mode=from?.mode||recommended(type)[0];const item=normalize({uid:'item-'+Date.now().toString(36)+'-'+(++sequence),type,mode,x,y,height:from?.height??o.start?.height??1.25,plinth:from?.plinth,rotation:from?.rotation??(isGear()&&type==='PROJECTOR'?180:spot?.rotation??o.start?.rotation??0),tiltX:from?.tiltX??0,tiltY:from?.tiltY??0,projection:from?.projection?structuredClone(from.projection):undefined});if(!item){toast('이 장비를 배치할 수 있는 공간이 없습니다');return;}items.push(item);drawItem(item);select(item.uid);renderCatalog();persist();toast(o.title+' 배치됨');}
function removeItem(uid){if(walkState)stopWalk();const i=items.findIndex(x=>x.uid===uid);if(i<0)return;const left=ridersOf(items[i]);disposeCta(items[i].piece);items[i].root.children[0]?.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});objectGroup.remove(items[i].root);clearHose(items[i]);items.splice(i,1);if(spaceId==='nightshift')drawHoses();for(const {it} of left){normalize(it);drawItem(it);}trackRig.invalidateShadows();updateProjections();selected=null;updateSelectionBox();renderPlaced();renderInspector();persist();toast('배치에서 제거했습니다');}
function select(uid){wake();selected=uid;gizmoFor(uid);if(isGear())setSettingsMode('gear');for(const d of ducts)highlightDuct(d);updateSelectionBox();renderPlaced();renderInspector();}
function selectedItem(){return items.find(x=>x.uid===selected);}
// Night Shift shows what is placed in the catalogue itself instead of in a second list.
const oneList=()=>spaceId==='nightshift';
function placedLine(it){return `${esc(!isGear()&&deskUnder(it)?'테이블 위':MODE[it.mode])} · ${round(it.x).toFixed(2)}, ${round(it.y).toFixed(2)} m`;}
function catalogCard(o){
 const on=oneList()?items.filter(it=>it.type===o.id):[],one=on.length===1&&on[0],title=`<strong>${esc(o.title)}</strong>`;
 const body=one?`<button class="pick" data-uid="${esc(one.uid)}" aria-current="${selected===one.uid}">${title}<small>${placedLine(one)}</small></button>`:on.length?`<div>${title}<span class="chips">${on.map((it,i)=>`<button data-uid="${esc(it.uid)}" aria-current="${selected===it.uid}" aria-label="${esc(o.title)} ${i+1}번 선택" title="${placedLine(it)}">${i+1}</button>`).join('')}</span></div>`:`<div>${title}<small>${oneList()?'배치 안 됨':esc(o.id)+' · '+esc(MODE[recommended(o.id)[0]])}</small></div>`;
 return `<div class="catalog-item"${on.length?' data-on':''}${on.some(it=>it.uid===selected)?' data-selected':''}>${o.photo?`<img src="${o.photo}" alt="">`:oneList()?'<span></span>':''}${body}<button data-add="${esc(o.id)}" aria-label="${esc(o.title)} ${on.length?'하나 더 ':''}추가">${on.length?'+1':'추가'}</button></div>`;
}
function renderPlaced(){$('.placed-wrap').hidden=oneList();if(oneList()){$('#placed-list').innerHTML='';$('#catalog-title').textContent=`사물 ${library.length}종 · ${items.length}점 배치`;renderCatalog();return;}const el=$('#placed-list');$('#placed-count').textContent=items.length+ducts.length+artworks.length+(station?.enabled?1:0)+(isGear()?'개':'점');if(!items.length&&!ducts.length&&!artworks.length&&!station?.enabled){el.innerHTML=`<p class="empty">왼쪽 아래에서 ${isGear()?'기자재':'사물'}를 추가하세요.</p>`;return;}el.innerHTML=artworks.map((a,i)=>`<button class="placed-row" data-uid="${esc(a.uid)}" aria-current="${selected===a.uid}"><span><strong>${esc(artDefs.get(a.type).title)}</strong><small>${esc(ARRANGE[a.arrange])} · ${esc(a.wallLabel||'벽면')} · 중심 ${a.center.toFixed(2)} m</small></span><span class="idx">W${i+1}</span></button>`).join('')+items.map((it,i)=>`<button class="placed-row" data-uid="${esc(it.uid)}" aria-current="${selected===it.uid}"><span><strong>${esc(byId.get(it.type).title)}</strong><small>${esc(!isGear()&&deskUnder(it)?'테이블 위':MODE[it.mode])} · ${round(it.x).toFixed(2)}, ${round(it.y).toFixed(2)} m</small></span><span class="idx">${String(i+1).padStart(2,'0')}</span></button>`).join('')+(station?.enabled?`<button class="placed-row" data-uid="${STATION_UID}" aria-current="${selected===STATION_UID}"><span><strong>연주 스테이션</strong><small>방향 ${round(station.rotation)}° · ${round(station.x).toFixed(2)}, ${round(station.y).toFixed(2)} m</small></span><span class="idx">S</span></button>`:'')+ducts.map((d,i)=>`<button class="placed-row" data-uid="${esc(d.uid)}" aria-current="${selected===d.uid}"><span><strong>${DW()} 설치 · ${d.seed}</strong><small>${esc(DUCT_MODE[d.plan?.sceneMode]||'')} · ${round(d.x).toFixed(2)}, ${round(d.y).toFixed(2)} m</small></span><span class="idx">D${i+1}</span></button>`).join('');for(const b of el.querySelectorAll('button'))b.addEventListener('click',()=>select(b.dataset.uid));}
function renderCatalog(){const q=$('#search').value.trim().toLowerCase();const filtered=library.filter(o=>(o.title+o.id+(o.model==='cta'?' 작품 거울 artwork':isMural(o)?' 작품 벽화 드로잉 글자 mural wall drawing artwork':o.model==='canvas'?' 작품 그림 painting artwork':o.model==='sinkstand'?' 작품 싱크대 개수대 좌대 sink artwork':o.model==='fold'?' 작품 금속판 유닛쿨러 unit cooler artwork':isHose(o)?' 주름관 주름 파이프 플렉시블 호스 flexible duct hose':o.model==='ventpipe'?' 작품 벤틸레이터 pvc pipe vent artwork':'')).toLowerCase().includes(q));$('#catalog').innerHTML=(hasArtworks()?[...artDefs.values()].filter(a=>(a.title+a.artist+a.id+' 작품 그림 artwork').toLowerCase().includes(q)).map(artCard).join(''):'')+(station&&!station.enabled&&'연주 스테이션 station'.includes(q)?STATION_CARD:'')+(hasDucts()&&'덕트 duct 곡관 파이프 pipe pvc'.includes(q)?ductCard():'')+filtered.map(catalogCard).join('')||'<p class="empty">검색 결과가 없습니다.</p>';for(const b of $('#catalog').querySelectorAll('[data-uid]'))b.addEventListener('click',()=>{const {uid}=b.dataset;select(uid);$(`#catalog [data-uid="${uid}"]`)?.focus({preventScroll:true});});for(const b of $('#catalog').querySelectorAll('[data-add]'))b.addEventListener('click',()=>b.dataset.add.startsWith('ART:')?addArtwork(b.dataset.add.slice(4)):b.dataset.add==='DUCT'?addDuct():b.dataset.add==='STATION'?setStationEnabled(true):addItem(b.dataset.add));}
function occupied(item){if(isMural(byId.get(item.type)))return false;const a=foot(item),desks=new Set(['DESK','STREAM_DESK']);return items.filter(other=>other!==item&&!isMural(byId.get(other.type))&&deskUnder(item)!==other&&deskUnder(other)!==item&&(isGear()||!deskUnder(item)===!deskUnder(other))&&!(item.type==='CHAIR'&&desks.has(other.type)||other.type==='CHAIR'&&desks.has(item.type))).some(other=>{const b=foot(other);return Math.abs(item.x-other.x)<a.hx+b.hx-.03&&Math.abs(item.y-other.y)<a.hy+b.hy-.03;});}
function renderInspector(){
 if(isGear()){renderGearInspector();return;}
 if(selected===STATION_UID&&station?.enabled){renderStationInspector();return;}
 const duct=selectedDuct();if(duct){renderDuctInspector(duct);return;}
 const art=selectedArtwork();if(art){renderArtworkInspector(art);return;}
 const el=$('#inspector'),it=selectedItem();
 if(!it){el.innerHTML='<div class="right-empty"><h3>사물을 선택하세요</h3><ol><li>왼쪽 목록에서 사물을 추가합니다.</li><li>공간 안에서 끌어 위치를 바꿉니다.</li><li>거치 방식과 회전 방향을 설정합니다.</li></ol><p class="mini-note">마지막 배치는 이 브라우저에 자동 저장됩니다. 다른 컴퓨터로 옮길 때는 상단의 배치 저장을 사용하세요.</p></div>';return;}
 const o=byId.get(it.type),rec=recommended(it.type),mounted=['legs','rod','hang','free'].includes(it.mode),low=minHeight(it).toFixed(2);
 const max=round(Math.max(.30,roofZ(it.y)-floorAt(meta,it.x,it.y)-displaySize(it).height-.20));
 const axes=isMural(o)?[]:o.furniture&&!o.model?[['rotation','수평 Z',0,360]]:[['rotation','수평 Z',0,360],['tiltX','앞뒤 X',-180,180],['tiltY','좌우 Y',-180,180]];
 const rotationRows=axes.map(([key,label,min,maxAngle])=>`<div class="axis-row"><label for="${key}">${label}</label><input id="${key}-range" type="range" min="${min}" max="${maxAngle}" step="5" value="${round(it[key])}" aria-label="${label} 회전"><input id="${key}" type="number" min="${min}" max="${maxAngle}" step="1" value="${round(it[key])}" aria-label="${label} 각도"></div>`).join('');
 el.innerHTML=`<div class="inspector">${o.photo?`<img class="object-photo"${['canvas','mural','fold','ventpipe','sinkstand','hubcap','bookstack','book','leaflets','hose'].includes(o.model)?' style="object-fit:contain"':''} src="${o.photo}" alt="${esc(o.title)} 참고 사진">`:''}<div class="object-title"><h3>${esc(o.title)}</h3><span class="badge">${esc(o.id)}</span></div><span class="control-label">거치 방식</span><div class="mode-grid">${modesOf(o).map(k=>[k,MODE[k]]).map(([k,v])=>`<button data-mode="${k}" aria-pressed="${it.mode===k}">${v}</button>`).join('')}</div><p class="recommend">${o.mount?`<strong>${esc(o.mount)}</strong> · ${esc(o.note)}`:`<strong>추천: ${esc(MODE[rec[0]])}</strong> · ${esc(rec[1])}`}</p>${isHose(o)?`<p class="micro" id="hose-note">${hoseNote(it)}</p>`:''}<div class="rule"></div>${isMural(o)?`<span class="control-label">그릴 벽</span><div class="mode-grid">${Object.keys(SIDES).map(k=>`<button data-wall="${k}" aria-pressed="${sideOf(it)===k}">${k}벽 · ${esc(meta.walls?.[k]?.name||'')}</button>`).join('')}</div>`:`<div class="rotation-head"><span class="control-label">사물 회전 (°)</span><button id="reset-rotation">초기화</button></div><div class="rotation-controls">${rotationRows}</div>`}<div class="rule"></div><div class="coord-grid"><div class="field"><label for="pos-x">좌우 X (m)</label><input id="pos-x" type="number" min="${bounds.min[0]}" max="${bounds.max[0]}" step="0.05" value="${round(it.x).toFixed(2)}"></div><div class="field"><label for="pos-y">앞뒤 Y (m)</label><input id="pos-y" type="number" min="${bounds.min[1]}" max="${bounds.max[1]}" step="0.05" value="${round(it.y).toFixed(2)}"></div><div class="field full"><label for="height">바닥 위 하단 높이 (m)</label><input id="height" type="number" min="${low}" max="${max}" step="0.05" value="${round(it.height).toFixed(2)}" ${mounted?'':'disabled'}></div>${mounted?`<div class="field full"><input id="height-range" class="range" type="range" min="${low}" max="${max}" step="0.01" value="${round(it.height).toFixed(2)}"></div>`:''}${it.mode==='plinth'?`<div class="field full"><label for="plinth-h">좌대 높이 (m)</label><input id="plinth-h" type="number" min="${PLINTH.min}" max="${PLINTH.max}" step="0.05" value="${round(it.plinth).toFixed(2)}"></div>`:''}</div><p id="collision-note" class="micro" style="color:#a15e3f" ${occupied(it)?'':'hidden'}>다른 사물과 바닥 면적이 겹칩니다.</p><div class="row-actions"><button id="duplicate">복제</button><button id="remove" class="danger">배치에서 제거</button></div><p class="mini-note">모델 크기 ${o.dimensions_m.width.toFixed(2)} × ${o.dimensions_m.depth.toFixed(2)} × ${o.dimensions_m.height.toFixed(2)} m · 위치는 공간 안쪽 기준</p></div>`;
 for(const b of el.querySelectorAll('[data-mode]'))b.addEventListener('click',()=>{const from=it.mode;it.mode=b.dataset.mode;if(it.mode==='legs'&&(from==='floor'||from==='plinth'))it.height=from==='plinth'?it.plinth:.3;syncItem(it);});
 for(const [id,key] of [['pos-x','x'],['pos-y','y'],['height','height'],['plinth-h','plinth']]){const inp=$('#'+id);inp?.addEventListener('change',()=>{const riders=ridersOf(it);it[key]=Number(inp.value);syncItem(it,riders);});}
 $('#height-range')?.addEventListener('input',e=>{it.height=Number(e.target.value);normalize(it);drawItem(it);$('#height').value=it.height.toFixed(2);});
 $('#height-range')?.addEventListener('change',()=>syncItem(it));
 for(const [key] of axes){
  const number=$('#'+key),range=$('#'+key+'-range');
  const preview=value=>{const riders=ridersOf(it);it[key]=Number(value);normalize(it);drawItem(it);carry(it,riders);number.value=round(it[key]);range.value=round(it[key]);$('#pos-x').value=it.x.toFixed(2);$('#pos-y').value=it.y.toFixed(2);$('#height').value=it.height.toFixed(2);const warning=$('#collision-note');if(warning)warning.hidden=!occupied(it);persist();};
  number.addEventListener('input',()=>{if(number.value!=='')preview(number.value);});
  number.addEventListener('change',()=>{preview(number.value);syncItem(it);});
  range.addEventListener('input',()=>preview(range.value));
  range.addEventListener('change',()=>syncItem(it));
 }
 for(const b of el.querySelectorAll('[data-wall]'))b.addEventListener('click',()=>{const k=b.dataset.wall;it.x=k==='B'?W:k==='D'?0:W/2;it.y=k==='A'?D:k==='C'?0:D/2;syncItem(it);});
 $('#reset-rotation')?.addEventListener('click',()=>{const riders=ridersOf(it);it.rotation=0;it.tiltX=0;it.tiltY=0;syncItem(it,riders);});
 $('#duplicate').addEventListener('click',()=>addItem(it.type,it));$('#remove').addEventListener('click',()=>removeItem(it.uid));
 if(hasDucts())$('#collision-note').insertAdjacentHTML('afterend',`<p id="duct-note" class="micro" style="color:#a15e3f" ${ductHit(it)?'':'hidden'}>${DW()}와 겹칩니다. ${DW()}를 선택해 ‘사물 피해 다시 생성’을 누르세요.</p>`);
}
function renderGearInspector(){
 const el=$('#inspector'),it=selectedItem();
 if(!it){el.innerHTML='<div class="right-empty"><h3>기자재를 선택하세요</h3><ol><li>QSC K8 한 조와 스탠드, 믹서, 프로젝터를 배치합니다.</li><li>평면 또는 입체에서 끌어 위치를 바꿉니다.</li><li>프로젝터의 투사 크기와 벽면 적합성을 확인합니다.</li></ol><p class="mini-note">배치는 자동 저장됩니다. 공연 실행 전에는 현장 치수와 전원·케이블 동선을 확인하세요.</p></div>';return;}
 const o=byId.get(it.type),speaker=it.type==='K8',projector=it.type==='PROJECTOR',mounted=speaker&&it.mode==='stand';
 const max=round(Math.max(.75,roofZ(it.y)-floorAt(meta,it.x,it.y)-o.dimensions_m.height-.2));
 const p=projector?projectionFor(it,meta.projectionWalls):null;
 const projectionNote=projector?`<div id="projection-info" class="projection-info"><strong>0.3:1 투사 미리보기 · 16:9</strong>${p?`<span>${esc(p.label)} · 렌즈–벽 ${p.distance.toFixed(2)} m</span><span>예상 화면 ${p.width.toFixed(2)} × ${p.height.toFixed(2)} m</span><span class="${p.valid?'ok':'warn'}">${p.valid?'벽면에 들어가는 배치입니다.':esc(p.reason)}</span>`:'<span class="warn">프로젝터 앞쪽에 투사 가능한 벽이 없습니다. 방향을 바꿔 주세요.</span>'}</div>`:'';
 el.innerHTML=`<div class="inspector"><div class="object-title"><h3>${esc(o.title)}</h3><span class="badge">${esc(o.id)}</span></div><p class="micro">${esc(o.note)}</p>${speaker?`<div class="rule"></div><span class="control-label">설치 방식</span><div class="mode-grid"><button data-mode="stand" aria-pressed="${mounted}">삼각 스탠드</button><button data-mode="floor" aria-pressed="${!mounted}">바닥 직접</button></div>`:''}<div class="rule"></div><div class="rotation-head"><span class="control-label">방향 (°)</span><button id="reset-rotation">초기화</button></div><div class="axis-row"><label for="rotation">수평 Z</label><input id="rotation-range" type="range" min="0" max="360" step="1" value="${round(it.rotation)}" aria-label="기자재 방향"><input id="rotation" type="number" min="0" max="360" step="1" value="${round(it.rotation)}" aria-label="기자재 방향 각도"></div><div class="rule"></div><div class="coord-grid"><div class="field"><label for="pos-x">좌우 X (m)</label><input id="pos-x" type="number" min="${bounds.min[0]}" max="${bounds.max[0]}" step="0.05" value="${round(it.x).toFixed(2)}"></div><div class="field"><label for="pos-y">앞뒤 Y (m)</label><input id="pos-y" type="number" min="${bounds.min[1]}" max="${bounds.max[1]}" step="0.05" value="${round(it.y).toFixed(2)}"></div>${mounted?`<div class="field full"><label for="height">스피커 하단 높이 (m)</label><input id="height" type="number" min="0.75" max="${max}" step="0.05" value="${it.height.toFixed(2)}"></div><div class="field full"><input id="height-range" class="range" type="range" min="0.75" max="${max}" step="0.01" value="${it.height.toFixed(2)}" aria-label="스피커 스탠드 높이"></div>`:''}</div>${projectionNote}${o.power?`<p class="micro" style="color:#b5651d">${esc(powerNote(it))}</p>`:''}<p id="collision-note" class="micro" style="color:#a15e3f" ${occupied(it)?'':'hidden'}>다른 기자재와 바닥 면적이 겹칩니다.</p><div class="row-actions"><button id="duplicate">복제</button><button id="remove" class="danger">배치에서 제거</button></div><p class="mini-note">${speaker?'K8 본체 0.28 × 0.269 × 0.45 m (QSC 사양). 스탠드 형상은 배치용 모형입니다.':projector?'렌즈 위치와 광학 오프셋은 기종마다 다릅니다. 표시 화면은 기하학적 예측입니다.':it.type==='MIXER'?'믹서 기종 미지정 · 크기는 배치용 예시입니다.':it.type==='CHAIR'?'데스크와는 겹침 경고를 표시하지 않습니다(책상 아래로 넣는 배치 허용).':'의자와는 겹침 경고를 표시하지 않습니다.'}</p></div>`;
 if(projector){$('#projection-info').insertAdjacentHTML('afterend','<div id="projector-editor"></div>');projectorEditor($('#projector-editor'),it,projectorRig,toast);}
 el.querySelector('.object-title').insertAdjacentHTML('afterend','<button id="focus-equipment" class="focus-equipment">장비 확대</button>');
 $('#focus-equipment').addEventListener('click',()=>{
  setView('3d');it.root.updateMatrixWorld(true);const center=new THREE.Box3().setFromObject(it.model).getCenter(new THREE.Vector3());
  const direction=new THREE.Vector3(.65,1,.45).normalize().applyAxisAngle(new THREE.Vector3(0,0,1),it.rotation*Math.PI/180);
  controls.target.copy(center);camera3.position.copy(center).addScaledVector(direction,Math.max(.9,o.dimensions_m.height*2.5));controls.update();updateRoom();
  $('#stage-title').textContent=`${o.title} · 장비 확대`;$('#stage-subtitle').textContent=`${Math.round(o.dimensions_m.width*1000)} × ${Math.round(o.dimensions_m.depth*1000)} × ${Math.round(o.dimensions_m.height*1000)} mm`;
 });
 for(const b of el.querySelectorAll('[data-mode]'))b.addEventListener('click',()=>{it.mode=b.dataset.mode;syncItem(it);});
 for(const [id,key] of [['pos-x','x'],['pos-y','y'],['height','height']])$('#'+id)?.addEventListener('change',e=>{it[key]=Number(e.target.value);syncItem(it);});
 $('#height-range')?.addEventListener('input',e=>{it.height=Number(e.target.value);normalize(it);drawItem(it);$('#height').value=it.height.toFixed(2);persist();});
 $('#height-range')?.addEventListener('change',()=>syncItem(it));
 const turn=value=>{const riders=ridersOf(it);it.rotation=Number(value);normalize(it);drawItem(it);carry(it,riders);$('#rotation').value=round(it.rotation);$('#rotation-range').value=round(it.rotation);$('#pos-x').value=it.x.toFixed(2);$('#pos-y').value=it.y.toFixed(2);persist();};
 $('#rotation').addEventListener('input',e=>{if(e.target.value!=='')turn(e.target.value);});
 $('#rotation').addEventListener('change',e=>{turn(e.target.value);syncItem(it);});
 $('#rotation-range').addEventListener('input',e=>turn(e.target.value));$('#rotation-range').addEventListener('change',()=>syncItem(it));
 $('#reset-rotation').addEventListener('click',()=>{it.rotation=0;syncItem(it);});
 $('#duplicate').addEventListener('click',()=>addItem(it.type,it));$('#remove').addEventListener('click',()=>removeItem(it.uid));
}

// Duct installations (Sunken ducts, Night Shift PVC pipes): the duct-simulator generator fills its own W×D×H
// region box. Moving the box keeps the generated route; 새로 생성 and
// 사물 피해 다시 생성 re-run it explicitly.
const DUCT_FIELDS=['profile','seed','complexity','type','mode','count','diameter','W','D','H','supports','plinth','avoid'];
const ductCard=()=>{const pipe=ductProfile()==='pipe';return `<div class="catalog-item"><svg class="duct-icon" viewBox="0 0 38 38" aria-hidden="true">${pipe?'<path d="M6 32V20a6 6 0 0 1 6-6h8a6 6 0 0 0 6-6V4" fill="none" stroke="currentColor" stroke-width="5"/><path d="M3 24h6M3 26.5h6M23 10h6M23 12.5h6" stroke="var(--panel)" stroke-width="1.2"/>':'<path d="M8 34V18a8 8 0 0 1 8-8h18" fill="none" stroke="currentColor" stroke-width="8"/><path d="M4 25h8M4 29h8M24 6v8M28 6v8" stroke="var(--panel)" stroke-width="1.4"/>'}</svg><div><strong>${pipe?'곡관 파이프 설치':'덕트 설치'}</strong><small>${pipe?'PIPE · PVC Ø110 · 랜덤 생성':'DUCT · 랜덤 생성'}</small></div><button data-add="DUCT" aria-label="${pipe?'곡관 파이프':'덕트'} 설치 추가">추가</button></div>`;};
function selectedDuct(){return ducts.find(d=>d.uid===selected);}
function serializeDuct(d){return {...Object.fromEntries(DUCT_FIELDS.map(k=>[k,d[k]])),x:round(d.x),y:round(d.y),rotation:round(d.rotation)};}
function validateDucts(list){if(!Array.isArray(list)||list.length>20)throw Error('덕트 설치 정보를 확인해 주세요.');for(const d of list)if(!d||['x','y','rotation','complexity','diameter','W','D','H','count'].some(k=>d[k]!=null&&!Number.isFinite(Number(d[k]))))throw Error('덕트 설치 정보를 확인해 주세요.');}
function ductExtent(d){const a=d.rotation*Math.PI/180,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a));return {hx:(d.W*c+d.D*s)/2,hy:(d.W*s+d.D*c)/2};}
// World point -> the generator's Y-up frame (x right, y up, z = -region Y).
function ductLocal(d,x,y,z){const a=d.rotation*Math.PI/180,dx=x-d.x,dy=y-d.y;return [dx*Math.cos(a)+dy*Math.sin(a),z-floorAt(meta,d.x,d.y),dx*Math.sin(a)-dy*Math.cos(a)];}
function itemBox(it){const s=displaySize(it),{hx,hy}=foot(it),bottom=baseZ(it),z=floorAt(meta,it.x,it.y);return {x0:it.x-hx,x1:it.x+hx,y0:it.y-hy,y1:it.y+hy,z0:z+(['plinth','legs','rod'].includes(it.mode)?0:bottom),z1:z+bottom+s.height};}
function ductBox(d,b){const p=[];for(const x of [b.x0,b.x1])for(const y of [b.y0,b.y1])for(const z of [b.z0,b.z1])p.push(ductLocal(d,x,y,z));const lo=i=>Math.min(...p.map(v=>v[i])),hi=i=>Math.max(...p.map(v=>v[i]));return {x0:lo(0),x1:hi(0),y0:lo(1),y1:hi(1),z0:lo(2),z1:hi(2)};}
function ductTouches(d,it){if(!d.plan)return false;const b=ductBox(d,itemBox(it));return d.plan.samples.some(([x,y,z,r])=>x>b.x0-r&&x<b.x1+r&&y>b.y0-r&&y<b.y1+r&&z>b.z0-r&&z<b.z1+r);}
function ductConflicts(d){return items.filter(it=>ductTouches(d,it));}
function ductHit(it){return ducts.some(d=>ductConflicts(d).includes(it));}
function normalizeDuct(d){
 d.profile=ductProfile();Object.assign(d,normalizeDuctParams(d));d.rotation=Number.isFinite(+d.rotation)?((+d.rotation%360)+360)%360:0;
 const x=Number.isFinite(+d.x)?+d.x:cx,y=Number.isFinite(+d.y)?+d.y:cy;d.H=round(Math.min(d.H,roofZ(y)-floorAt(meta,x,y)));
 const {hx,hy}=ductExtent(d),fit=fitPlacement(meta,x,y,hx,hy,{bottom:0,top:d.H});if(!fit)return null;d.x=fit.x;d.y=fit.y;d.H=round(Math.min(d.H,ductRoom(d)));return d;
}
// Lowest roof over the region footprint: Night Shift's gable drops to the eave at walls A and C.
function ductRoom(d){const {hy}=ductExtent(d),f=floorAt(meta,d.x,d.y);return Math.min(roofZ(clamp(d.y-hy,bounds.min[1],bounds.max[1])),roofZ(clamp(d.y+hy,bounds.min[1],bounds.max[1])),roofZ(d.y))-f;}
function disposeDuct(d){if(!d.root)return;d.root.traverse(o=>{if(o.geometry&&!isSharedDuctResource(o.geometry))o.geometry.dispose();for(const m of [o.material].flat())if(m&&!isSharedDuctResource(m))m.dispose();});objectGroup.remove(d.root);d.root=null;}
function highlightDuct(d){if(!d.root)return;const on=selected===d.uid;for(const o of d.root.children){if(o.userData.ductPad||o.userData.ductOutline)o.visible=on;}}
// The region guides belong to the selection: hidden ones must not catch clicks or hovers.
function raycastWhenVisible(r,hits){if(this.visible)THREE.Mesh.prototype.raycast.call(this,r,hits);}
function drawDuct(d,regenerate=true){
 d.fitted=pickKeys(d,DUCT_PLACE);
 if(walkState)stopWalk();
 if(regenerate||!d.plan)d.plan=planDuct(d,d.avoid?items.map(it=>ductBox(d,itemBox(it))):[]);
 disposeDuct(d);const root=new THREE.Group();root.name=d.uid;root.userData.uid=d.uid;
 const model=buildDuct(d.plan);model.rotation.x=Math.PI/2;root.add(model);
 const pad=new THREE.Mesh(new THREE.PlaneGeometry(d.W,d.D),new THREE.MeshBasicMaterial({color:0xa45b37,transparent:true,opacity:.1,depthWrite:false}));pad.position.z=.007;pad.renderOrder=1;pad.raycast=raycastWhenVisible;pad.userData.ductPad=true;
 const outline=new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(d.W,d.D,d.H)),new THREE.LineBasicMaterial({color:0xa45b37,transparent:true,opacity:.4}));outline.position.z=d.H/2;outline.raycast=()=>{};outline.userData.ductOutline=true;
 // The bold edge is the back face that 벽면 부착 ducts treat as the wall.
 const back=new THREE.Mesh(new THREE.BoxGeometry(d.W,.05,.012),new THREE.MeshBasicMaterial({color:0xa45b37}));back.position.set(0,d.D/2-.025,.008);back.raycast=raycastWhenVisible;back.userData.ductOutline=true;
 root.add(pad,outline,back);root.position.set(d.x,d.y,floorAt(meta,d.x,d.y));root.rotation.z=d.rotation*Math.PI/180;
 d.root=root;objectGroup.add(root);highlightDuct(d);if(selected===d.uid)updateSelectionBox();trackRig.invalidateShadows();
}
const DUCT_PLACE=['W','D','H','x','y','rotation'],pickKeys=(o,keys)=>Object.fromEntries(keys.map(k=>[k,o[k]]));
function syncDuct(d,regenerate=true){if(!normalizeDuct(d)){toast(`${DW()} 영역이 공간에 들어가지 않습니다`);if(d.fitted){Object.assign(d,d.fitted);if(selected===d.uid)renderInspector();}return false;}drawDuct(d,regenerate);renderPlaced();if(selected===d.uid)renderInspector();persist();return true;}
function moveDuct(d,x,y){d.x=x;d.y=y;if(!normalizeDuct(d))return;d.root.position.set(d.x,d.y,floorAt(meta,d.x,d.y));updateSelectionBox();const ix=$('#duct-x'),iy=$('#duct-y');if(ix)ix.value=d.x.toFixed(2);if(iy)iy.value=d.y.toFixed(2);}
function addDuct(params={}){
 if(!hasDucts())return null;if(walkState)stopWalk();if(ducts.length>=20){toast(`${DW()} 설치는 한 공간에 20개까지 추가할 수 있습니다`);return null;}
 const d=normalizeDuct({...(isSunken()?{x:4,y:-2.5}:{x:cx,y:cy}),rotation:0,seed:Math.floor(Math.random()*1e9),...params,uid:'duct-'+Date.now().toString(36)+'-'+(++sequence)});
 if(!d){toast(`${DW()} 영역을 놓을 자리가 없습니다`);return null;}
 ducts.push(d);drawDuct(d);select(d.uid);persist();toast(`${DW()} 설치 추가됨 · ${DW()} ${d.plan.totals.ducts}개`);return d.uid;
}
function removeDuct(uid){const i=ducts.findIndex(d=>d.uid===uid);if(i<0)return;disposeDuct(ducts[i]);ducts.splice(i,1);selected=null;updateSelectionBox();renderPlaced();renderInspector();persist();toast(`${DW()} 설치를 제거했습니다`);}
function loadDucts(raw){if(walkState)stopWalk();for(const d of ducts)disposeDuct(d);ducts=[];if(hasDucts())for(const r of raw.slice(0,20)){const d=normalizeDuct({...r,uid:'duct-'+Date.now().toString(36)+'-'+(++sequence)});if(d){ducts.push(d);drawDuct(d);}}if(!selectedItem()&&!selectedDuct())selected=items[0]?.uid||ducts[0]?.uid||null;for(const d of ducts)highlightDuct(d);updateSelectionBox();renderPlaced();renderInspector();persist();}
function exportDuctGLB(d){new GLTFExporter().parse(d.root.children[0],res=>download(res,`9forest_duct_${d.seed}.glb`,'model/gltf-binary'),err=>toast('GLB 내보내기 실패: '+err),{binary:true});}
function renderDuctInspector(d){
 const el=$('#inspector'),conflicts=ductConflicts(d),pipe=d.profile==='pipe',[wMin,wMax,dMin,dMax,hMin,step]=pipe?[.6,8,.6,6,.6,.1]:[2,16,2,13,2,.5];
 const choice=(id,label,value,options)=>`<div class="field full"><label for="${id}">${label}</label><select id="${id}">${options.map(([k,t])=>`<option value="${k}" ${k===value?'selected':''}>${t}</option>`).join('')}</select></div>`;
 const slider=(id,label,min,max,step,value,shown)=>`<div class="light-slider"><label for="${id}">${label}<output id="${id}-v">${shown}</output></label><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}"></div>`;
 const kv=rows=>`<div class="duct-kv">${rows.map(([k,v])=>`<span>${esc(k)}</span><b>${esc(v)}</b>`).join('')}</div>`;
 el.innerHTML=`<div class="inspector duct-editor"><div class="object-title"><h3>${pipe?'곡관 파이프 설치':'덕트 설치'}</h3><span class="badge">${pipe?'PIPE':'DUCT'}</span></div><p class="micro">${pipe?'덕트 시뮬레이터의 생성 규칙을 사물 R01 곡관 파이프 규격(외경 110 mm · 관벽 4 mm · 흰 PVC)으로 줄여 영역 안에 엘보·소켓 이음 배관을 랜덤 생성합니다.':'덕트 시뮬레이터의 생성 규칙으로 영역 안에 스파이럴·플렉시블 덕트를 랜덤 생성합니다.'} 같은 시드에서 값만 바꾸면 비교가 쉽습니다.</p>
<div class="row-actions"><button id="duct-new">새로 생성</button><button id="duct-reroute">사물 피해 다시 생성</button></div>
<div class="field full" style="margin-top:12px"><label for="duct-seed">시드</label><input id="duct-seed" type="number" min="1" step="1" value="${d.seed}"></div>
${slider('duct-complexity','복잡도',1,10,.5,d.complexity,d.complexity)}
${pipe?`<p class="mini-note">규격 고정 · 외경 110 mm · 관벽 4 mm · 흰 PVC · 엘보 이음부 소켓</p>`:choice('duct-type','덕트 종류',d.type,[['auto','자동 (랜덤)'],['rigid','스파이럴 강성 덕트'],['flex','플렉시블 알루미늄'],['mix','혼합']])}
${choice('duct-mode','설치 방식',d.mode,[['auto','자동 (랜덤)'],['floor','바닥 설치'],['wall','벽면 부착'],['ceiling','천장 매달기'],['mixed','혼합']])}
${slider('duct-count',`${DW()} 개수`,0,8,1,d.count,d.count||'자동')}
${pipe?'':slider('duct-diameter','기본 직경 (m)',.2,1.4,.05,d.diameter,d.diameter.toFixed(2))}
<div class="rule"></div><span class="control-label">설치 영역 (m)</span><div class="coord-grid"><div class="field"><label for="duct-W">폭</label><input id="duct-W" type="number" min="${wMin}" max="${wMax}" step="${step}" value="${d.W}"></div><div class="field"><label for="duct-D">깊이</label><input id="duct-D" type="number" min="${dMin}" max="${dMax}" step="${step}" value="${d.D}"></div><div class="field"><label for="duct-H">높이</label><input id="duct-H" type="number" min="${hMin}" max="${round(ductRoom(d))}" step="0.1" value="${d.H}"></div><div class="field"><label for="duct-rotation">회전 (°)</label><input id="duct-rotation" type="number" min="0" max="360" step="15" value="${round(d.rotation)}"></div><div class="field"><label for="duct-x">좌우 X</label><input id="duct-x" type="number" step="0.05" value="${round(d.x).toFixed(2)}"></div><div class="field"><label for="duct-y">앞뒤 Y</label><input id="duct-y" type="number" step="0.05" value="${round(d.y).toFixed(2)}"></div></div>
<div class="light-switches" style="margin-top:12px"><label><input type="checkbox" id="duct-supports" ${d.supports?'checked':''}>지지대</label><label><input type="checkbox" id="duct-plinth" ${d.plinth?'checked':''}>좌대</label><label><input type="checkbox" id="duct-avoid" ${d.avoid?'checked':''}>생성할 때 배치된 사물 피하기</label></div>
${pipe?'<p class="mini-note">높이는 처마(2.7 m)까지입니다. 천장 매달기는 영역 윗면에, 벽면 부착은 영역의 굵은 선 쪽을 벽으로 씁니다. 회전으로 원하는 벽에 붙이세요.</p>':`<p class="mini-note">높이는 리깅 그리드(5.7 m)까지입니다. 천장 매달기는 영역 윗면에 매답니다. 벽면 부착은 영역의 굵은 선 쪽을 벽으로 씁니다. 회전 90°로 서측(D) 박공벽에 붙이면 필라스터 없이 넓게 쓸 수 있습니다.</p>`}
${conflicts.length?`<p class="micro" style="color:#a15e3f">${DW()}와 겹치는 사물 ${conflicts.length}점: ${esc(conflicts.map(it=>byId.get(it.type).title).join(', '))}</p>`:''}
<div class="rule"></div><span class="control-label">결과</span>${kv(d.plan.stats)}<span class="control-label" style="margin-top:12px">복잡도 → 생성 파라미터</span>${kv(d.plan.rules)}
<div class="row-actions"><button id="duct-dup">복제</button><button id="duct-glb">GLB</button><button id="duct-remove" class="danger">제거</button></div></div>`;
 let pending=0;const regen=()=>{clearTimeout(pending);pending=setTimeout(()=>syncDuct(d),30);};
 for(const k of ['complexity','count','diameter']){const inp=$('#duct-'+k);if(!inp)continue;inp.addEventListener('input',()=>{$('#duct-'+k+'-v').textContent=k==='count'?(+inp.value||'자동'):k==='diameter'?(+inp.value).toFixed(2):inp.value;d[k]=+inp.value;});inp.addEventListener('change',regen);}
 for(const k of ['type','mode'])$('#duct-'+k)?.addEventListener('change',e=>{d[k]=e.target.value;regen();});
 for(const k of ['W','D','H','seed'])$('#duct-'+k).addEventListener('change',e=>{d[k]=Number(e.target.value);regen();});
 for(const k of ['supports','plinth','avoid'])$('#duct-'+k).addEventListener('change',e=>{d[k]=e.target.checked;if(k==='avoid')persist();else regen();});
 for(const k of ['x','y','rotation'])$('#duct-'+k).addEventListener('change',e=>{d[k]=Number(e.target.value);syncDuct(d,false);});
 $('#duct-new').addEventListener('click',()=>{d.seed=Math.floor(Math.random()*1e9);syncDuct(d);});
 $('#duct-reroute').addEventListener('click',()=>{d.avoid=true;syncDuct(d);toast(ductConflicts(d).length?'일부 사물은 피하지 못했습니다':'사물을 피해 다시 생성했습니다');});
 $('#duct-dup').addEventListener('click',()=>addDuct({...serializeDuct(d),x:d.x+.5,y:d.y-.5}));$('#duct-glb').addEventListener('click',()=>exportDuctGLB(d));$('#duct-remove').addEventListener('click',()=>removeDuct(d.uid));
}
// Live-performance station (Sunken v5 desk setup): stored apart from the hall so it
// can be moved, rotated or removed like a placed piece. Its footprint becomes a
// placement/walk obstacle only while it is in the space.
function buildStation(s){
 const root=new THREE.Group();root.name=STATION_UID;root.userData.uid=STATION_UID;
 for(const m of s.meshes){
  let g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(m.vertices,3));g.setIndex(m.faces);const indexed=g;g=g.toNonIndexed();indexed.dispose();g.computeVertexNormals();
  const mesh=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:m.color||'#777',metalness:.35,roughness:.62,side:THREE.DoubleSide,emissive:m.emissive||'#000000',emissiveIntensity:m.emissive?1.3:0}));
  mesh.name=m.name;mesh.castShadow=!/rug|sticker|patch/.test(m.name);mesh.receiveShadow=true;mesh.userData.tether=!!m.tether;root.add(mesh);
 }
 roomGroup.add(root);return root;
}
function stationDefault(){return {enabled:true,x:room.station.pivot[0],y:room.station.pivot[1],rotation:0};}
function stationExtent(st){const [x0,y0,x1,y1]=room.station.footprint,a=st.rotation*Math.PI/180,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a)),w=x1-x0,d=y1-y0;return {hx:(w*c+d*s)/2,hy:(w*s+d*c)/2};}
function stationAtOrigin(){const p=room.station.pivot;return Math.hypot(station.x-p[0],station.y-p[1])<.02&&station.rotation%360===0;}
// The station only collides with the building; objects and ducts move out of its way.
// Its bounding box grazes the south pilaster at the modelled spot, which is always allowed.
function fitStation(x,y){const p=room.station.pivot;if(Math.hypot(x-p[0],y-p[1])<.02&&station.rotation%360===0)return {x:p[0],y:p[1]};const {hx,hy}=stationExtent(station);return fitPlacement(room.metadata,x,y,hx,hy,{bottom:0,top:room.station.height});}
function stationMeta(){
 if(!station?.enabled)return room.metadata;
 const {hx,hy}=stationExtent(station);
 return {...room.metadata,obstacles:[...room.metadata.obstacles,{id:'live-station',kind:'station',bounds:[station.x-hx,station.y-hy,station.x+hx,station.y+hy],minZ:0,maxZ:room.station.height}]};
}
function placeStation(){
 if(!stationRoot)return;stationRoot.visible=!!station?.enabled;if(!station)return;
 stationRoot.position.set(station.x,station.y,floorAt(room.metadata,station.x,station.y));stationRoot.rotation.z=station.rotation*Math.PI/180;
 const home=stationAtOrigin();for(const m of stationRoot.children)if(m.userData.tether)m.visible=home;
 sunkenRig.setStation(station);
}
function loadStation(raw){
 if(!room.station){station=null;return;}
 station=stationDefault();
 if(raw&&typeof raw==='object'){station.enabled=raw.enabled!==false;for(const k of ['x','y','rotation'])if(Number.isFinite(+raw[k]))station[k]=+raw[k];}
 station.rotation=((station.rotation%360)+360)%360;
 const fit=fitStation(station.x,station.y);if(fit){station.x=fit.x;station.y=fit.y;}else Object.assign(station,stationDefault(),{enabled:station.enabled});
 meta=stationMeta();placeStation();
}
function validateStation(s){if(typeof s!=='object'||!s||['x','y','rotation'].some(k=>s[k]!=null&&!Number.isFinite(Number(s[k]))))throw Error('연주 스테이션 정보를 확인해 주세요.');}
function moveStation(x,y){const fit=fitStation(x,y);if(!fit)return;station.x=fit.x;station.y=fit.y;placeStation();updateSelectionBox();const ix=$('#station-x'),iy=$('#station-y');if(ix)ix.value=station.x.toFixed(2);if(iy)iy.value=station.y.toFixed(2);}
// Re-apply the station obstacle and push placed objects/duct regions out of it.
function commitStation(){
 meta=stationMeta();placeStation();
 for(const it of items)if(normalize(it))drawItem(it);
 for(const d of ducts)if(normalizeDuct(d))drawDuct(d,false);
 updateSelectionBox();renderPlaced();renderInspector();renderCatalog();persist();
}
function setStationEnabled(enabled){
 if(!station)return;station.enabled=enabled;
 if(enabled){const fit=fitStation(station.x,station.y)||(Object.assign(station,stationDefault()),fitStation(station.x,station.y));if(fit){station.x=fit.x;station.y=fit.y;}selected=STATION_UID;toast('연주 스테이션을 다시 놓았습니다');}
 else{if(selected===STATION_UID)selected=null;toast('연주 스테이션을 공간에서 뺐습니다');}
 commitStation();
}
const STATION_CARD='<div class="catalog-item"><svg class="duct-icon" viewBox="0 0 38 38" aria-hidden="true"><rect x="5" y="15" width="28" height="5" fill="currentColor"/><rect x="8" y="20" width="4" height="13" fill="currentColor"/><rect x="26" y="20" width="4" height="13" fill="currentColor"/><rect x="13" y="7" width="12" height="8" fill="none" stroke="currentColor" stroke-width="2"/></svg><div><strong>연주 스테이션</strong><small>STATION · 다시 놓기</small></div><button data-add="STATION" aria-label="연주 스테이션 다시 놓기">추가</button></div>';
function renderStationInspector(){
 const el=$('#inspector'),[x0,y0,x1,y1]=room.station.footprint;
 el.innerHTML=`<div class="inspector"><div class="object-title"><h3>연주 스테이션</h3><span class="badge">STATION</span></div><p class="micro">데스크, 노트북·컨트롤러, 모니터 스피커, 랙·플라이트 케이스, 러그와 케이블로 된 v5 라이브 셋업입니다. 끌어서 옮기거나 회전하고, 필요 없으면 공간에서 뺄 수 있습니다.</p><div class="rule"></div><div class="rotation-head"><span class="control-label">방향 (°)</span><button id="station-reset-rotation">초기화</button></div><div class="axis-row"><label for="station-rotation">수평 Z</label><input id="station-rotation-range" type="range" min="0" max="360" step="15" value="${round(station.rotation)}" aria-label="스테이션 방향"><input id="station-rotation" type="number" min="0" max="360" step="1" value="${round(station.rotation)}" aria-label="스테이션 방향 각도"></div><div class="rule"></div><div class="coord-grid"><div class="field"><label for="station-x">좌우 X (m)</label><input id="station-x" type="number" step="0.05" value="${round(station.x).toFixed(2)}"></div><div class="field"><label for="station-y">앞뒤 Y (m)</label><input id="station-y" type="number" step="0.05" value="${round(station.y).toFixed(2)}"></div></div><div class="row-actions"><button id="station-home">원래 위치로</button><button id="station-remove" class="danger">공간에서 빼기</button></div><p class="mini-note">점유 범위 ${(x1-x0).toFixed(2)} × ${(y1-y0).toFixed(2)} m · 높이 ${room.station.height.toFixed(2)} m. 놓을 때 겹친 사물과 덕트 영역은 밀려납니다. 원래 위치를 벗어나면 벽 콘센트·앰프 선반으로 가던 케이블 2가닥은 숨기고, 트러스의 스테이지 스폿은 스테이션을 따라 비춥니다.</p></div>`;
 const turn=(v,commit)=>{station.rotation=((Number(v)%360)+360)%360;moveStation(station.x,station.y);$('#station-rotation').value=round(station.rotation);$('#station-rotation-range').value=round(station.rotation);if(commit)commitStation();};
 $('#station-rotation-range').addEventListener('input',e=>turn(e.target.value,false));$('#station-rotation-range').addEventListener('change',e=>turn(e.target.value,true));
 $('#station-rotation').addEventListener('change',e=>turn(e.target.value,true));$('#station-reset-rotation').addEventListener('click',()=>turn(0,true));
 for(const k of ['x','y'])$('#station-'+k).addEventListener('change',e=>{const v=Number(e.target.value);if(Number.isFinite(v)){moveStation(k==='x'?v:station.x,k==='y'?v:station.y);commitStation();}});
 $('#station-home').addEventListener('click',()=>{Object.assign(station,stationDefault());commitStation();});
 $('#station-remove').addEventListener('click',()=>setStationEnabled(false));
}
// Wall-hung artworks (WESS+). Each artwork snaps to the nearest interior wall face:
// dragging slides it along walls, the hanging height is the composition's centre
// line above the floor in front of the wall. Stored in the layout JSON as `artworks`.
const ART_MAX=20,ART_DEFAULT_CENTER=1.45;
function selectedArtwork(){return artworks.find(a=>a.uid===selected);}
function artNormal(a){const r=a.rotation*Math.PI/180;return [Math.cos(r),Math.sin(r)];}
function artFloor(a){const [nx,ny]=artNormal(a);return floorAt(meta,a.x+nx*.3,a.y+ny*.3);}
function artFits(a){return wallFit(wallMeshes,artDefs.get(a.type),a,artFloor(a));}
function wallLabel(o){const u=o.userData;return /^Column/i.test(o.name)?'기둥':u.wall?`${u.wall}면`:u.internalWall?'내벽':'벽면';}
// Only interior faces: the floor just in front of the wall must be walkable room.
function interiorHit(hit){if(!hit)return null;const p=hit.point,n=hit.normal;return canPlace(meta,p.x+n.x*.3,p.y+n.y*.3,0,0,.01)?hit:null;}
function applyWallHit(a,hit){a.x=hit.point.x;a.y=hit.point.y;a.rotation=((Math.atan2(hit.normal.y,hit.normal.x)*180/Math.PI)%360+360)%360;a.wallLabel=wallLabel(hit.object);}
function serializeArtwork(a){return {type:a.type,arrange:a.arrange,x:Math.round(a.x*1000)/1000,y:Math.round(a.y*1000)/1000,rotation:round(a.rotation),center:round(a.center),gap:Math.round(a.gap*1000)/1000};}
function validateArtworks(list){if(!Array.isArray(list)||list.length>ART_MAX)throw Error('벽면 작품 정보를 확인해 주세요.');for(const a of list)if(!a||!artDefs.has(a.type)||['x','y','rotation','center','gap'].some(k=>a[k]!=null&&!Number.isFinite(Number(a[k]))))throw Error('벽면 작품 정보를 확인해 주세요.');}
// First visit: hang the set on the main room's long A wall, left of the column.
function defaultArtworks(){return [...artDefs.values()].slice(0,1).map(d=>({type:d.id,arrange:'both',x:2.75,y:4.4,rotation:270,center:ART_DEFAULT_CENTER,gap:d.gap_m}));}
function normalizeArtwork(a){
 const def=artDefs.get(a.type);if(!def)return null;
 a.arrange=ARRANGE[a.arrange]?a.arrange:'both';
 a.gap=clamp(Number.isFinite(+a.gap)?+a.gap:def.gap_m,0,.6);a.center=Number.isFinite(+a.center)?+a.center:ART_DEFAULT_CENTER;
 a.rotation=Number.isFinite(+a.rotation)?((+a.rotation%360)+360)%360:0;a.x=Number.isFinite(+a.x)?+a.x:cx;a.y=Number.isFinite(+a.y)?+a.y:cy;
 const [nx,ny]=artNormal(a),z=floorAt(meta,a.x+nx*.3,a.y+ny*.3)+a.center;
 const hit=interiorHit(wallFromRay(wallMeshes,new THREE.Vector3(a.x+nx*.2,a.y+ny*.2,z),new THREE.Vector3(-nx,-ny,0),.5))||interiorHit(nearestWall(wallMeshes,a.x+nx*.2,a.y+ny*.2,z,1.4));
 if(!hit)return null;applyWallHit(a,hit);
 a.center=round(clampCenter(def,a,roofZ(a.y)-artFloor(a)));a.fits=artFits(a);return a;
}
function disposeArtwork(a){if(!a.root)return;a.root.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});objectGroup.remove(a.root);a.root=null;}
function placeArtwork(a){a.root.traverse(o=>{if(o.userData.planMarker)o.visible=view==='top';});a.root.position.set(a.x,a.y,artFloor(a));a.root.rotation.z=a.rotation*Math.PI/180-Math.PI/2;if(selected===a.uid)updateSelectionBox();}
function drawArtwork(a){
 if(walkState)stopWalk();disposeArtwork(a);
 a.root=buildArtwork(artDefs.get(a.type),a);a.root.name=a.uid;a.root.userData.uid=a.uid;objectGroup.add(a.root);
 placeArtwork(a);updateProjections();trackRig.invalidateShadows();
}
function syncArtwork(a){if(!normalizeArtwork(a)){toast('작품을 걸 벽을 찾지 못했습니다');return;}drawArtwork(a);renderPlaced();if(selected===a.uid)renderInspector();persist();}
function addArtwork(type,params=null){
 if(!hasArtworks()||!artDefs.has(type))return null;if(walkState)stopWalk();
 if(artworks.length>=ART_MAX){toast(`벽면 작품은 한 공간에 ${ART_MAX}점까지 걸 수 있습니다`);return null;}
 const def=artDefs.get(type),last=artworks.at(-1);
 let a={...defaultArtworks()[0],type,gap:def.gap_m,...(params||{}),uid:'art-'+Date.now().toString(36)+'-'+(++sequence)};
 // A second copy goes next to the last one on the same wall.
 if(!params&&last){const r=last.rotation*Math.PI/180,step=artworkLayout(def,last).width+.5;a={...a,x:last.x-Math.sin(r)*step,y:last.y+Math.cos(r)*step,rotation:last.rotation,center:last.center,arrange:last.arrange,gap:last.gap};}
 if(!normalizeArtwork(a)){toast('작품을 걸 벽을 찾지 못했습니다');return null;}
 artworks.push(a);drawArtwork(a);select(a.uid);renderCatalog();persist();toast(`${def.title} · ${a.wallLabel}에 걸었습니다${a.fits?'':' · 벽 끝이나 개구부에 걸립니다'}`);return a.uid;
}
function removeArtwork(uid){const i=artworks.findIndex(a=>a.uid===uid);if(i<0)return;disposeArtwork(artworks[i]);artworks.splice(i,1);updateProjections();trackRig.invalidateShadows();selected=null;updateSelectionBox();renderPlaced();renderInspector();persist();toast('벽면 작품을 제거했습니다');}
function loadArtworks(raw){
 if(walkState)stopWalk();for(const a of artworks)disposeArtwork(a);artworks=[];
 if(hasArtworks())for(const r of raw.slice(0,ART_MAX)){if(!r||!artDefs.has(r.type))continue;const a=normalizeArtwork({...r,uid:'art-'+Date.now().toString(36)+'-'+(++sequence)});if(a){artworks.push(a);drawArtwork(a);}}
 if(!selectedItem()&&!selectedDuct()&&!selectedArtwork())selected=artworks[0]?.uid||items[0]?.uid||ducts[0]?.uid||null;
 updateSelectionBox();renderPlaced();renderInspector();persist();
}
const artPlane=new THREE.Plane(new THREE.Vector3(0,0,1),0);
function dragArtwork(a){
 let hit=view==='top'?null:interiorHit(wallFromRay(wallMeshes.filter(m=>m.visible),caster.ray.origin,caster.ray.direction));
 if(!hit){const z=artFloor(a)+a.center;artPlane.constant=-z;if(caster.ray.intersectPlane(artPlane,hitPoint))hit=interiorHit(nearestWall(wallMeshes,hitPoint.x,hitPoint.y,z,1.6));}
 if(!hit)return;applyWallHit(a,hit);placeArtwork(a);a.fits=artFits(a);updateProjections();
 const note=$('#art-fit');if(note){note.className=a.fits?'ok':'warn';note.textContent=artFitText(a);}const w=$('#art-wall');if(w)w.textContent=artWallText(a);
}
// Move along the wall: + is towards the viewer's right when facing the artwork.
function slideArtwork(a,d){const r=a.rotation*Math.PI/180;a.x-=Math.sin(r)*d;a.y+=Math.cos(r)*d;syncArtwork(a);}
const artFitText=a=>a.fits?'벽면 안에 들어갑니다.':'벽 끝·모서리나 창·문 개구부에 걸립니다. 벽을 따라 옮겨 주세요.';
const artWallText=a=>`${a.wallLabel} · X ${a.x.toFixed(2)} · Y ${a.y.toFixed(2)} m · 방향 ${Math.round(a.rotation)}°`;
const artCard=d=>`<div class="catalog-item"><img src="${d.thumb}" alt=""><div><strong>${esc(d.title)}</strong><small>ARTWORK · 벽면 · ${d.parts.length}단</small></div><button data-add="ART:${esc(d.id)}" aria-label="${esc(d.title)} 벽에 걸기">걸기</button></div>`;
// Eye-level, straight-on view of the artwork from 3.2 m (or as far as the room allows).
function focusArtwork(a){
 setView('3d');const [nx,ny]=artNormal(a),floor=artFloor(a),c=new THREE.Vector3(a.x,a.y,floor+a.center);
 let d=3.2;const back=wallFromRay(wallMeshes,new THREE.Vector3(a.x+nx*.05,a.y+ny*.05,floor+1.6),new THREE.Vector3(nx,ny,0),d+.4);if(back)d=Math.max(1.2,back.point.distanceTo(c)-.35);
 camera3.fov=50;camera3.updateProjectionMatrix();controls.target.copy(c);camera3.position.set(a.x+nx*d,a.y+ny*d,floor+1.6);controls.update();updateRoom();
 $('#stage-title').textContent=`${artDefs.get(a.type).title} · 정면`;$('#stage-subtitle').textContent=`${a.wallLabel} · 눈높이 160 cm · 거리 ${d.toFixed(1)} m`;
}
function renderArtworkInspector(a){
 const el=$('#inspector'),def=artDefs.get(a.type),lay=artworkLayout(def,a),ceiling=roofZ(a.y)-artFloor(a);
 const lo=round(lay.total/2+.05),hi=round(Math.max(lo,ceiling-lay.total/2-.05)),both=a.arrange==='both';
 const sizes=def.parts.map(p=>`${p.label} ${(p.width_m*100).toFixed(1)} × ${(p.height_m*100).toFixed(1)} cm`).join(' · ');
 el.innerHTML=`<div class="inspector"><img class="object-photo" style="object-fit:contain" src="${def.thumb}" alt="${esc(def.title)} 전체 사진"><div class="object-title"><h3>${esc(def.title)}</h3><span class="badge">ARTWORK</span></div><button id="art-focus" class="focus-equipment">작품 정면 보기</button><p class="micro">${esc(def.note)}</p>
<span class="control-label">구성</span><div class="mode-grid">${Object.entries(ARRANGE).map(([k,v])=>`<button data-arrange="${k}" aria-pressed="${a.arrange===k}">${v}</button>`).join('')}</div>
<div class="rule"></div><span class="control-label">걸이 높이</span>
<div class="coord-grid"><div class="field full"><label for="art-center">작품 중심 높이 (m · 바닥 기준)</label><input id="art-center" type="number" min="${lo}" max="${hi}" step="0.01" value="${a.center.toFixed(2)}"></div><div class="field full"><input id="art-center-range" class="range" type="range" min="${lo}" max="${hi}" step="0.01" value="${a.center.toFixed(2)}" aria-label="작품 중심 높이"></div>
<div class="field full"><label for="art-gap">상·하단 간격 (cm)</label><input id="art-gap" type="number" min="0" max="60" step="0.5" value="${(a.gap*100).toFixed(1)}" ${both?'':'disabled'}></div></div>
<p class="micro" id="art-span">하단 ${lay.bottom.toFixed(2)} m · 상단 ${lay.top.toFixed(2)} m · 전체 높이 ${lay.total.toFixed(2)} m</p>
<div class="rule"></div><span class="control-label">벽면 위치</span><p class="micro" id="art-wall">${esc(artWallText(a))}</p>
<div class="row-actions"><button id="art-left">◀ 10 cm</button><button id="art-right">10 cm ▶</button></div>
<div class="projection-info" style="margin-top:12px"><strong>벽면 확인</strong><span id="art-fit" class="${a.fits?'ok':'warn'}">${artFitText(a)}</span></div>
<div class="row-actions"><button id="art-dup">복제</button><button id="art-remove" class="danger">벽에서 내리기</button></div>
<p class="mini-note">${esc(sizes)} · 간격 기본 ${(def.gap_m*100).toFixed(0)} cm(사진 측정). 작품을 끌면 가까운 벽면을 따라 붙습니다. 키보드 ←→ 벽을 따라 이동, ↑↓ 높이 조절. 종이 두께와 핀은 생략하고 벽에서 4 mm 띄운 평면으로 표현했습니다.</p></div>`;
 for(const b of el.querySelectorAll('[data-arrange]'))b.addEventListener('click',()=>{a.arrange=b.dataset.arrange;syncArtwork(a);});
 const setCenter=(v,commit)=>{a.center=clamp(Number(v),lo,hi);if(commit){syncArtwork(a);return;}drawArtwork(a);$('#art-center').value=a.center.toFixed(2);const l=artworkLayout(def,a);$('#art-span').textContent=`하단 ${l.bottom.toFixed(2)} m · 상단 ${l.top.toFixed(2)} m · 전체 높이 ${l.total.toFixed(2)} m`;};
 $('#art-center-range').addEventListener('input',e=>setCenter(e.target.value,false));$('#art-center-range').addEventListener('change',e=>setCenter(e.target.value,true));
 $('#art-center').addEventListener('change',e=>setCenter(e.target.value,true));
 $('#art-gap').addEventListener('change',e=>{a.gap=clamp(Number(e.target.value)/100,0,.6);syncArtwork(a);});
 $('#art-left').addEventListener('click',()=>slideArtwork(a,-.1));$('#art-right').addEventListener('click',()=>slideArtwork(a,.1));
 $('#art-focus').addEventListener('click',()=>focusArtwork(a));
 $('#art-dup').addEventListener('click',()=>addArtwork(a.type));$('#art-remove').addEventListener('click',()=>removeArtwork(a.uid));
}
// Random object layout: seeded, each object on its recommended mount, fitted around
// walls, fixed obstacles and the live station (via normalize), kept clear of duct
// geometry and 0.45 m apart so the walking route stays open.
const RANDOM_GAP=.45;
let randomState={seed:0,count:8,source:'library'};
function restoreRandomState(raw){
 randomState={seed:raw?normalizeSeed(raw.seed):0,count:clamp(Math.round(+raw?.count||8),1,20),source:raw?.source==='current'?'current':'library'};
 $('#random-seed').value=randomState.seed||'';$('#random-count').value=randomState.count;$('#random-source').value=randomState.source;
}
function randomCandidate(c,placed){
 const mode=recommended(c.type)[0],height=mode==='hang'?1.4+1.2*c.heightT:mode==='rod'?.9+.5*c.heightT:1.25;
 const it=normalize({uid:'random-candidate',type:c.type,mode,x:c.x,y:c.y,height,rotation:c.rotation,tiltX:0,tiltY:0});if(!it)return null;
 const a=foot(it);
 if(placed.some(o=>{const b=foot(o);return Math.abs(it.x-o.x)<a.hx+b.hx+RANDOM_GAP&&Math.abs(it.y-o.y)<a.hy+b.hy+RANDOM_GAP;}))return null;
 if(ducts.some(d=>ductTouches(d,it)))return null;
 return it;
}
function applyRandomLayout(seed){
 if(isGear())return null;
 const source=$('#random-source').value==='current'&&items.length?'current':'library',count=clamp(Math.round(+$('#random-count').value||8),1,20);
 const types=source==='current'?[...new Set(items.filter(it=>!byId.get(it.type)?.furniture).map(it=>it.type))]:library.filter(o=>!o.furniture).map(o=>o.id);
 const regions=(meta.floorRegions||[{bounds:[bounds.min[0],bounds.min[1],bounds.max[0],bounds.max[1]]}]).filter(r=>!/stair/i.test(`${r.id||''} ${r.kind||''}`));
 const {placed,skipped}=randomLayout({seed,count:source==='current'?types.length:count,types,regions,tryPlace:randomCandidate});
 randomState={seed:normalizeSeed(seed),count,source};$('#random-seed').value=randomState.seed;
 // Desks are not part of the random draw; keep the ones already placed.
 const keep=items.filter(it=>byId.get(it.type)?.furniture).map(({type,mode,x,y,height,plinth,rotation,tiltX,tiltY})=>({type,mode,x,y,height,plinth,rotation,tiltX,tiltY}));
 loadItems([...placed.map(({type,mode,x,y,height,rotation})=>({type,mode,x,y,height,rotation,tiltX:0,tiltY:0})),...keep]);
 toast(`시드 ${randomState.seed} · ${placed.length}점 랜덤 배치${skipped.length?` · ${skipped.length}점은 자리가 없어 제외`:''}`);
 return {seed:randomState.seed,placed:placed.length,skipped};
}
$('#random-new').addEventListener('click',()=>applyRandomLayout(Math.floor(Math.random()*1e9)+1));
$('#random-apply').addEventListener('click',()=>applyRandomLayout($('#random-seed').value||Math.floor(Math.random()*1e9)+1));
function moveSelected(it,x,y){const riders=ridersOf(it);it.x=x;it.y=y;normalize(it);drawItem(it);carry(it,riders);const ix=$('#pos-x'),iy=$('#pos-y');if(ix)ix.value=it.x.toFixed(2);if(iy)iy.value=it.y.toFixed(2);const warning=$('#collision-note');if(warning)warning.hidden=!occupied(it);const hoseLine=$('#hose-note');if(hoseLine&&isHose(byId.get(it.type)))hoseLine.textContent=hoseNote(it);const ductNote=$('#duct-note');if(ductNote)ductNote.hidden=!ductHit(it);}
// Number fields in the settings panel scrub with a vertical drag: up = larger,
// down = smaller, one step per 6 px (Shift: 5 steps). A plain click still edits.
// Panels re-render while dragging, so the field is looked up by id every time.
(()=>{
 const panel=$('.right'),PX=6,EVERY=80;let scrub=null;
 const skip=el=>el.disabled||!el.id||el.id==='duct-seed';
 function apply(){
  const s=scrub;s.timer=0;const el=document.getElementById(s.id);if(!el||s.value===s.sent)return;
  // Start from the values at the beginning of the drag, so clamps met on the way (roof height, walls) undo themselves.
  if(s.target){const riders=s.target.type?ridersOf(s.target):[];Object.assign(s.target,s.snapshot);carry(s.target,riders);}
  s.sent=s.value;el.value=s.value.toFixed(s.digits);
  el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
 }
 panel.addEventListener('pointerdown',e=>{
  const el=e.target.closest?.('input[type="number"]');if(!el||skip(el)||e.button!==0||e.pointerType==='touch')return;
  const step=Number(el.step)||1,duct=selectedDuct(),item=isGear()?null:selectedItem(),target=duct||item||null;
  scrub={id:el.id,pointer:e.pointerId,y:e.clientY,active:false,value:Number(el.value)||0,sent:Number(el.value)||0,raw:Number(el.value)||0,step,digits:Math.max(step%1?2:0,(el.value.split('.')[1]||'').length),target,
   snapshot:target&&pickKeys(target,duct?DUCT_PLACE:['x','y','height','plinth','rotation','tiltX','tiltY']),timer:0};
 });
 window.addEventListener('pointermove',e=>{
  const s=scrub;if(!s||e.pointerId!==s.pointer)return;
  if(!s.active){if(Math.abs(e.clientY-s.y)<4)return;s.active=true;s.y=e.clientY;document.activeElement?.blur?.();panel.setPointerCapture(e.pointerId);document.documentElement.classList.add('scrubbing');return;}
  e.preventDefault();const el=document.getElementById(s.id);if(!el)return;
  s.raw+=(s.y-e.clientY)/PX*s.step*(e.shiftKey?5:1);s.y=e.clientY;
  const lo=el.min===''?-Infinity:Number(el.min),hi=el.max===''||s.id==='duct-H'?Infinity:Number(el.max);s.raw=clamp(s.raw,lo,hi);
  const start=s.start??=s.sent;s.value=clamp(Number((start+Math.round((s.raw-start)/s.step)*s.step).toFixed(3)),lo,hi);
  if(!s.timer&&s.value!==s.sent)s.timer=setTimeout(apply,EVERY);
 });
 const end=e=>{const s=scrub;if(!s||e.pointerId!==s.pointer)return;if(s.active){clearTimeout(s.timer);apply();document.documentElement.classList.remove('scrubbing');}scrub=null;};
 window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);
})();
const caster=new THREE.Raycaster(),mouse=new THREE.Vector2(),floorPlane=new THREE.Plane(new THREE.Vector3(0,0,1),0),lightPlane=new THREE.Plane(new THREE.Vector3(0,0,1),-2.58),hitPoint=new THREE.Vector3();
function pointer(e){const r=renderer.domElement.getBoundingClientRect();mouse.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);caster.setFromCamera(mouse,camera);}
function beginWalkPointer(e){if(e.button!==0||walkState.pointer)return;walkState.pointer={id:e.pointerId,startX:e.clientX,startY:e.clientY,lastX:e.clientX,lastY:e.clientY};renderer.domElement.setPointerCapture(e.pointerId);e.preventDefault();}
function moveWalkPointer(e){const state=walkState,p=state?.pointer;if(!p||e.pointerId!==p.id)return;const dx=e.clientX-p.lastX,dy=e.clientY-p.lastY;if(Math.hypot(e.clientX-p.startX,e.clientY-p.startY)>4&&!state.peek?.dragging){cameraWalk.getWorldDirection(walkDirection);state.peek={dragging:true,yaw:Math.atan2(walkDirection.y,walkDirection.x),pitch:Math.atan2(walkDirection.z,Math.hypot(walkDirection.x,walkDirection.y)),quaternion:cameraWalk.quaternion.clone(),releasedAt:0};}if(state.peek?.dragging){state.peek.yaw-=dx*.004;state.peek.pitch=clamp(state.peek.pitch-dy*.0032,-1.2,1.2);setWalkDirection(state.peek.quaternion,state.peek.yaw,state.peek.pitch);cameraWalk.quaternion.copy(state.peek.quaternion);}p.lastX=e.clientX;p.lastY=e.clientY;e.preventDefault();}
function endWalkPointer(e){const state=walkState,p=state?.pointer;if(!p||e.pointerId!==p.id)return false;state.pointer=null;if(state.peek?.dragging){state.peek.dragging=false;state.peek.origin=state.peek.quaternion.clone();state.peek.releasedAt=performance.now();}return true;}
// Move gizmo: clicking an object (or duct region) shows double arrows until the click falls elsewhere, for
// X (좌우), Y (앞뒤) and Z (위아래 = 거치 높이). Dragging an arrow moves only along it.
const GIZMO_AXES=[['x',[1,0,0],0xd0533f],['y',[0,1,0],0x4f9a5c],['z',[0,0,1],0x3b78c4]];
const gizmo=(()=>{const g=new THREE.Group();g.name='move-gizmo';g.visible=false;g.renderOrder=20;g.userData.viewerOnly=true;
 const cone=new THREE.ConeGeometry(.07,.2,18),shaft=new THREE.CylinderGeometry(.018,.018,.5,10),hitGeo=new THREE.CylinderGeometry(.09,.09,.75,8);
 for(const [axis,dir,color] of GIZMO_AXES){const arm=new THREE.Group();arm.userData.axis=axis;const mat=new THREE.MeshBasicMaterial({color,depthTest:false,transparent:true,opacity:.9});
  for(const sign of [1,-1]){const s=new THREE.Mesh(shaft,mat);s.position.y=sign*.5;const c=new THREE.Mesh(cone,mat);c.position.y=sign*.85;if(sign<0)c.rotation.z=Math.PI;for(const m of [s,c]){m.renderOrder=20;m.raycast=()=>{};arm.add(m);}}
  // The middle stays free, so the object itself can still be grabbed there.
  for(const sign of [1,-1]){const hit=new THREE.Mesh(hitGeo,new THREE.MeshBasicMaterial({visible:false}));hit.position.y=sign*.6;hit.userData.axis=axis;arm.add(hit);}
  arm.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(...dir));arm.userData.mat=mat;g.add(arm);}
 scene.add(g);return g;})();
let gizmoTarget=null;
const gizmoPoint=new THREE.Vector3(),gizmoBox=new THREE.Box3();
function gizmoEnabled(){return !walkState&&settingsMode!=='lighting'&&$('#render-panel').hidden;}
function hasHeight(it){return !!it&&!onFloorOnly(byId.get(it.type))&&!deskUnder(it)&&(!isGear()||it.mode==='stand');}
const onPlinth=it=>it.mode==='floor'||it.mode==='plinth';
function gizmoCentre(t){if(t.duct)return gizmoPoint.set(t.duct.x,t.duct.y,floorAt(meta,t.duct.x,t.duct.y)+Math.min(t.duct.H/2,1.2));gizmoBox.setFromObject(t.item.model||t.item.root);return gizmoBox.getCenter(gizmoPoint);}
function placeGizmo(){
 if(!gizmoTarget||!gizmoEnabled()){gizmo.visible=false;return;}
 const t=gizmoTarget;if(t.item&&!items.includes(t.item)||t.duct&&!ducts.includes(t.duct)){hideGizmo();return;}
 gizmo.position.copy(gizmoCentre(t));
 const scale=camera.isOrthographicCamera?(camera.top-camera.bottom)/camera.zoom*.09:camera.position.distanceTo(gizmo.position)*.12;gizmo.scale.setScalar(scale);
 const view=camera.getWorldDirection(new THREE.Vector3());
 for(const arm of gizmo.children){const axis=arm.userData.axis,dir=new THREE.Vector3(...GIZMO_AXES.find(a=>a[0]===axis)[1]);
  // Hide arms that point at the camera, and 위아래 where the object has no adjustable height.
  arm.visible=Math.abs(dir.dot(view))<.94&&(axis!=='z'||hasHeight(t.item));
  arm.userData.mat.opacity=drag?.axis===axis||t.hover===axis?1:.78;}
 gizmo.visible=true;
}
// The arrows belong to the selected object: they come with a click on it and go with a click elsewhere.
function gizmoFor(uid){const item=items.find(x=>x.uid===uid),duct=ducts.find(x=>x.uid===uid);if(!item&&!duct){hideGizmo();return;}if((gizmoTarget?.item||gizmoTarget?.duct)!==(item||duct))gizmoTarget=item?{item}:{duct};placeGizmo();}
function hideGizmo(){if(drag?.axis)return;gizmoTarget=null;gizmo.visible=false;renderer.domElement.style.cursor='';}
function updateHover(){if(!gizmoEnabled())return;const axis=gizmoHit();if(gizmoTarget)gizmoTarget.hover=axis;renderer.domElement.style.cursor=axis?'grab':targetAt()?'move':'';}
function gizmoHit(){if(!gizmo.visible)return null;const h=caster.intersectObjects(gizmo.children.filter(a=>a.visible),true)[0];return h?.object.userData.axis||null;}
function targetAt(){const hit=caster.intersectObjects([...items.map(i=>i.root),...ducts.map(d=>d.root)],true)[0];if(!hit)return null;let n=hit.object;while(n.parent&&!n.userData.uid)n=n.parent;const item=items.find(x=>x.uid===n.userData.uid),duct=ducts.find(x=>x.uid===n.userData.uid);return item?{item}:duct?{duct}:null;}
// Parameter along the axis line (through origin o, direction a) closest to the pointer ray.
function axisParam(o,a){const d=caster.ray.direction,w=o.clone().sub(caster.ray.origin),b=a.dot(d),den=1-b*b;if(den<1e-4)return null;return (b*d.dot(w)-a.dot(w))/den;}
function startAxisDrag(axis,e){
 const t=gizmoTarget,a=new THREE.Vector3(...GIZMO_AXES.find(x=>x[0]===axis)[1]),o=gizmo.position.clone(),s0=axisParam(o,a);if(s0==null)return false;
 const obj=t.item||t.duct;select(obj.uid);gizmoTarget=t;
 drag={uid:obj.uid,axis,a,o,s0,x0:obj.x,y0:obj.y,h0:t.item?(onPlinth(t.item)?(t.item.mode==='plinth'?t.item.plinth:0):t.item.height):0,pointer:e.pointerId};controls.enabled=false;renderer.domElement.setPointerCapture(e.pointerId);placeGizmo();return true;
}
function moveAxisDrag(){
 const s=axisParam(drag.o,drag.a);if(s==null)return;const delta=s-drag.s0,it=items.find(x=>x.uid===drag.uid),duct=ducts.find(x=>x.uid===drag.uid);
 if(drag.axis==='z'){if(!it)return;const h=Math.round((drag.h0+delta)*100)/100;
  if(onPlinth(it)){const mode=h<PLINTH.min-.01?'floor':'plinth',changed=mode!==it.mode;it.mode=mode;it.plinth=Math.max(PLINTH.min,h);normalize(it);drawItem(it);if(changed)renderInspector();const ph=$('#plinth-h');if(ph&&it.plinth)ph.value=it.plinth.toFixed(2);placeGizmo();return;}
  it.height=h;normalize(it);drawItem(it);const hi=$('#height'),hr=$('#height-range');if(hi)hi.value=it.height.toFixed(2);if(hr)hr.value=it.height;}
 else{const x=Math.round((drag.x0+delta*drag.a.x)*100)/100,y=Math.round((drag.y0+delta*drag.a.y)*100)/100;if(it)moveSelected(it,x,y);if(duct)moveDuct(duct,x,y);}
 placeGizmo();
}
renderer.domElement.addEventListener('pointerleave',()=>{if(!drag&&gizmoTarget)gizmoTarget.hover=null;});
// A click (not an orbit drag) on empty space clears the selection and its orange guides.
let emptyPress=null;
function deselect(){if(!selected||walkState||settingsMode==='lighting'||!$('#render-panel').hidden)return;select(null);hideGizmo();}
window.addEventListener('pointerup',e=>{const p=emptyPress;if(!p||p.pointer!==e.pointerId)return;emptyPress=null;if(Math.hypot(e.clientX-p.x,e.clientY-p.y)<=4)deselect();});
window.addEventListener('pointercancel',()=>{emptyPress=null;});
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.target.closest?.('input,select,textarea'))deselect();});
renderer.domElement.addEventListener('pointerdown',e=>{
 emptyPress=null;
 if(walkState){beginWalkPointer(e);return;}if(e.button!==0)return;pointer(e);
 const axis=gizmoEnabled()&&gizmoHit();if(axis&&startAxisDrag(axis,e))return;
 const hit=caster.intersectObjects([...artworks.map(a=>a.root),...items.map(i=>i.root),...ducts.map(d=>d.root),...(station?.enabled&&stationRoot?[stationRoot]:[]),...trackRig.pickables],true)[0];if(!hit){emptyPress={pointer:e.pointerId,x:e.clientX,y:e.clientY};return;}
 let node=hit.object;while(node.parent&&!node.userData.lampId&&!node.userData.uid)node=node.parent;
 if(node.userData.lampId){
  const id=node.userData.lampId;trackRig.select(id);setSettingsMode('lighting');
  if(caster.ray.intersectPlane(lightPlane,hitPoint)){const l=trackRig.selectedLamp,p=railPoint(l.rail,l.t);drag={lampId:id,dx:p[0]-hitPoint.x,dy:p[1]-hitPoint.y,pointer:e.pointerId};}
 }else{
  const art=artworks.find(x=>x.uid===node.userData.uid);if(art){select(art.uid);drag={uid:art.uid,art:true,pointer:e.pointerId};controls.enabled=false;renderer.domElement.setPointerCapture(e.pointerId);return;}
  const it=items.find(x=>x.uid===node.userData.uid)||ducts.find(x=>x.uid===node.userData.uid)||(node.userData.uid===STATION_UID&&{uid:STATION_UID,...station});if(!it)return;select(it.uid);
  // Things on a table follow the pointer at the height of its top.
  if(it.type&&isMural(byId.get(it.type))&&view!=='top'){const h=wallPoint(caster.ray.origin,caster.ray.direction,W,D,H);if(h)drag={uid:it.uid,wall:h.side,dx:it.x-h.point.x,dy:it.y-h.point.y,pointer:e.pointerId};}
  const plane=it.type&&!isGear()&&deskUnder(it)?new THREE.Plane(new THREE.Vector3(0,0,1),-floorAt(meta,it.x,it.y)-baseZ(it)):floorPlane;
  if(!drag&&caster.ray.intersectPlane(plane,hitPoint))drag={uid:it.uid,dx:it.x-hitPoint.x,dy:it.y-hitPoint.y,pointer:e.pointerId,plane};
 }
 if(drag){controls.enabled=false;renderer.domElement.setPointerCapture(e.pointerId);}
});
renderer.domElement.addEventListener('pointermove',e=>{
 if(walkState){moveWalkPointer(e);return;}
 if(!drag){if(!gizmoEnabled()||e.buttons)return;pointer(e);updateHover();return;}
 if(e.pointerId!==drag.pointer)return;pointer(e);
 if(drag.axis){renderer.domElement.style.cursor='grabbing';moveAxisDrag();return;}
 if(drag.art){const a=artworks.find(x=>x.uid===drag.uid);if(a)dragArtwork(a);return;}
 // A mural slides along its wall, and onto another when the pointer reaches it.
 if(drag.wall){const it=items.find(x=>x.uid===drag.uid),h=wallPoint(caster.ray.origin,caster.ray.direction,W,D,H);if(!it||!h)return;if(h.side!==drag.wall){drag.wall=h.side;drag.dx=drag.dy=0;}const along=h.side==='A'||h.side==='C';moveSelected(it,along?h.point.x+drag.dx:h.side==='B'?W:0,along?h.side==='A'?D:0:h.point.y+drag.dy);return;}
 if(caster.ray.intersectPlane(drag.lampId?lightPlane:drag.plane||floorPlane,hitPoint)){
  if(drag.lampId){trackRig.move(drag.lampId,hitPoint.x+drag.dx,hitPoint.y+drag.dy);lightEditor.refreshPosition();}
  else{const it=items.find(x=>x.uid===drag.uid),duct=ducts.find(x=>x.uid===drag.uid);if(it)moveSelected(it,hitPoint.x+drag.dx,hitPoint.y+drag.dy);if(duct)moveDuct(duct,hitPoint.x+drag.dx,hitPoint.y+drag.dy);if(drag.uid===STATION_UID)moveStation(hitPoint.x+drag.dx,hitPoint.y+drag.dy);placeGizmo();}
 }
});
function stopDrag(){if(!drag)return;const {uid,lampId,art,axis}=drag;drag=null;controls.enabled=true;if(axis)updateHover();if(art){const a=artworks.find(x=>x.uid===uid);if(a){a.fits=artFits(a);updateProjections();renderInspector();}}renderPlaced();persist();if(lampId)lightEditor.render();else if(uid===STATION_UID)commitStation();else if(items.some(x=>x.uid===uid)||ducts.some(x=>x.uid===uid))renderInspector();}
renderer.domElement.addEventListener('pointerup',e=>{if(!endWalkPointer(e))stopDrag();});renderer.domElement.addEventListener('pointercancel',e=>{if(!endWalkPointer(e))stopDrag();});renderer.domElement.addEventListener('lostpointercapture',e=>{if(!endWalkPointer(e))stopDrag();});
renderer.domElement.addEventListener('keydown',e=>{if(walkState)return;const art=selectedArtwork();if(art&&e.key.startsWith('Arrow')){e.preventDefault();const step=e.shiftKey?.10:.02;if(e.key==='ArrowLeft'||e.key==='ArrowRight')slideArtwork(art,(e.key==='ArrowRight'?1:-1)*step*2.5);else{art.center+=(e.key==='ArrowUp'?1:-1)*step;syncArtwork(art);}return;}if(selected===STATION_UID&&station?.enabled&&e.key.startsWith('Arrow')){e.preventDefault();const step=e.shiftKey?.10:.05;moveStation(station.x+(e.key==='ArrowRight')*step-(e.key==='ArrowLeft')*step,station.y+(e.key==='ArrowUp')*step-(e.key==='ArrowDown')*step);commitStation();return;}const duct=selectedDuct();if(duct&&e.key.startsWith('Arrow')){e.preventDefault();const step=e.shiftKey?.10:.05;moveDuct(duct,duct.x+(e.key==='ArrowRight')*step-(e.key==='ArrowLeft')*step,duct.y+(e.key==='ArrowUp')*step-(e.key==='ArrowDown')*step);persist();renderPlaced();return;}const it=selectedItem();if(!it)return;const step=e.shiftKey?.10:.05;if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();if(e.key==='ArrowLeft')it.x-=step;if(e.key==='ArrowRight')it.x+=step;if(e.key==='ArrowUp')it.y+=step;if(e.key==='ArrowDown')it.y-=step;syncItem(it);}});

function download(content,name,mime){const blob=new Blob([content],{type:mime}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function validateLayout(data){
 if(!data||!Array.isArray(data.items)||data.items.length>100)throw Error('배치 파일 형식을 확인해 주세요.');
 const id=data.space_id??'nightshift';if(!Object.hasOwn(spaces,id))throw Error('지원하지 않는 공간입니다.');
 if(data.version!=null&&![2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17].includes(data.version))throw Error('지원하지 않는 배치 파일 버전입니다.');
 const validTypes=new Set((id==='spacehim'?input.equipment:[...input.objects,...(id==='nightshift'?input.furniture||[]:[])]).map(o=>o.id));
 for(const r of data.items){if(!r||!validTypes.has(r.type)||['x','y','height','rotation','tiltX','tiltY'].some(k=>r[k]!=null&&!Number.isFinite(Number(r[k]))))throw Error('배치 위치나 종류를 확인해 주세요.');if(r.type==='PROJECTOR')validateProjection(r.projection);}
 if(data.ducts!=null)validateDucts(data.ducts);if(data.artworks!=null)validateArtworks(data.artworks);if(data.station!=null)validateStation(data.station);
 if(id==='spacehim')validateLighting(data.lighting);
 return id;
}
function loadItems(raw){if(walkState)stopWalk();if(!Array.isArray(raw)||raw.length>100)throw Error('배치 파일 형식을 확인해 주세요.');const fresh=[];for(const r of raw){if(!r||!byId.has(r.type))continue;const it=normalize({uid:'item-'+Date.now().toString(36)+'-'+(++sequence),type:r.type,mode:r.mode,x:Number(r.x),y:Number(r.y),height:Number(r.height),plinth:r.plinth==null?undefined:Number(r.plinth),rotation:Number(r.rotation),tiltX:Number(r.tiltX??0),tiltY:Number(r.tiltY??0),projection:r.projection?structuredClone(r.projection):undefined});if(it)fresh.push(it);}for(const it of items){disposeCta(it.piece);clearHose(it);it.root.children[0]?.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});objectGroup.remove(it.root);}items=fresh;for(const it of items)drawItem(it);updateProjections();trackRig.invalidateShadows();selected=items[0]?.uid||null;updateSelectionBox();renderPlaced();renderInspector();persist();}
// Night Shift opens with the show as laid out by the artist until a browser has its own save.
const demo=[['CTA','floor',1.18,3.95,0,90],['CANVAS','free',2.86,.0245,.63,180],['CANVAS162','free',5.9755,2.3,.5,270],['MURAL','free',6,2.3,.5,270],['FOLD','floor',.95,2.35,0,120],['VENT','floor',3.83,1.63,0,0],['SINK','floor',.8,.88,0,90],['R07','free',2.25,4.55,1.2,0],['T3','floor',3.45,4.26,0,0],['HOSE160','floor',.31,.23,0,330],['HOSE120','floor',4.99,1.63,0,90],['HOSE400','floor',1.93,2.92,0,120]];
function restoreItems(){
 let stored=memoryLayouts.get(spaceId);try{stored??=JSON.parse(localStorage.getItem(storageKey())||(spaceId==='nightshift'?localStorage.getItem(LEGACY_STORAGE):null)||'null');}catch{}
 stored=upgradeLayout(stored);
 // A save that holds only pieces no longer offered here would open an empty room.
 if(spaceId==='nightshift'&&Array.isArray(stored?.items)&&stored.items.length&&!stored.items.some(it=>byId.has(it?.type)))stored=null;
 if(spaceId==='nightshift')stored=addPrints(stored);
 loadStation(stored?.station);
 const gearDefault=[...SPEAKERS.map(k=>[k.type,k.mode,k.x,k.y,k.height,k.rotation]),['MIXER','floor',CONSOLE.x,CONSOLE.y,0,CONSOLE.rotation],['PROJECTOR','floor',PROJECTOR.x,PROJECTOR.y,0,PROJECTOR.rotation],...EVENT_SETUP.map(it=>[it.type,'floor',it.x,it.y,0,it.rotation]),[GUITAR.type,'floor',GUITAR.x,GUITAR.y,0,GUITAR.rotation]];
 const fallback=(spaceId==='nightshift'?demo:isGear()?gearDefault:[]).map(([type,mode,x,y,height,rotation])=>({type,mode,x,y,height,rotation,tiltX:0,tiltY:0}));
 if(spaceId==='nightshift')fallback.push(...printsOn(fallback.find(it=>it.type==='T3')));
 try{
  if(stored&&validateLayout({...stored,space_id:stored.space_id??spaceId})===spaceId){if(isGear())trackRig.restore(Number(stored.version)<12||Number(stored.version)<17&&isLegacyStageLighting(stored.lighting)?stageLighting():stored.lighting);loadItems(layoutItems({...stored,space_id:stored.space_id??spaceId}));}
  else{if(isGear())trackRig.restore(stageLighting());loadItems(fallback);}
 }catch{if(isGear())trackRig.restore(stageLighting());loadItems(fallback);}
 try{loadDucts(hasDucts()&&Array.isArray(stored?.ducts)?stored.ducts:[]);}catch{loadDucts([]);}
 try{loadArtworks(!hasArtworks()?[]:Array.isArray(stored?.artworks)?stored.artworks:defaultArtworks());}catch{loadArtworks([]);}
 restoreRandomState(stored?.random);
 applySpaceLighting();
}
// The address always names the open space (?space=…), so every space has its own
// link. Choosing a space adds a history entry; other parameters and # stay.
function spaceFromURL(){try{const q=new URL(location.href).searchParams.get('space');return Object.hasOwn(spaces,q)?q:null;}catch{return null;}}
function syncSpaceURL(replace){
 try{const url=new URL(location.href);if(url.searchParams.get('space')===spaceId)return;url.searchParams.set('space',spaceId);history[replace?'replaceState':'pushState'](null,'',url);}catch{}
}
window.addEventListener('popstate',()=>{const id=spaceFromURL();if(id)setSpace(id,{fromURL:true});});
function setSpace(id,{initial=false,fromURL=false}={}){
 if(!Object.hasOwn(spaces,id))throw Error('지원하지 않는 공간입니다.');
 if(!initial&&id===spaceId)return;
 if(walkState)stopWalk(false);if(drag){const p=drag.pointer;stopDrag();if(renderer.domElement.hasPointerCapture(p))renderer.domElement.releasePointerCapture(p);}
 if(!initial)persist();
 for(const it of items){disposeCta(it.piece);clearHose(it);clearGroup(it.root.children[0]);objectGroup.remove(it.root);}items=[];for(const d of ducts)disposeDuct(d);ducts=[];for(const a of artworks)disposeArtwork(a);artworks=[];selected=null;
 projectorRig.clear();setRoomData(id);shots=[];activeShot=-1;renderShotList();$('#unconfirmed').checked=false;$('#power-control').hidden=id!=='spacehim';$('#audio-control').hidden=id!=='spacehim';$('#video-control').hidden=id!=='spacehim';$('#unconfirmed-control').hidden=!isGear();buildRoom();$('#space-select').value=id;$('#search').value='';
 $('#space-note').textContent=isSunken()?'[virtual] nineforests v5 콘셉트 공간 · 행잉 기준 리깅 5.7 m · 공간별 배치 자동 저장':isGear()?'도면 방향으로 표시 · 천고 2.64 m · 내부 구획 치수 확인 필요':id==='wess'?'도면 기반 · 층고 2.70 m 가정 · 공간별 배치 자동 저장':'사진 기반 공간 복원 · 공간별 배치 자동 저장';
 if(isGear())$('#space-note').insertAdjacentHTML('beforeend','<br><a href="https://github.com/choiboryeon/9forest_viewer/blob/main/docs/spacehim-model-review.md" target="_blank" rel="noopener">구조 검토 보고서 보기</a>');
 $('#library-eyebrow').textContent=isGear()?`PERFORMANCE GEAR / ${input.equipment.length} TYPES`:id==='nightshift'?`WORKS / ${library.length}`:'OBJECT LIBRARY / 20';
 $('#library-title').textContent=isGear()?'기자재 선택':'사물 선택';
 $('#random-wrap').hidden=isGear()||id==='nightshift';
 $('#library-intro').textContent=hasDucts()?`${isSunken()?'덕트':'곡관 파이프'} 설치와 사물을 추가한 뒤 공간 안에서 끌어 놓으세요.`:isGear()?'K8 스피커 2대와 스탠드, 믹서, 단초점 프로젝터를 이동해 공연 배치를 검토하세요.':hasArtworks()?'벽면 작품은 벽을 따라 끌어 옮기고, 사물은 공간 안에서 끌어 놓으세요.':'사물을 추가한 뒤 공간 안에서 끌어 놓으세요.';
 $('#catalog-title').textContent=isGear()?'공연 기자재':isSunken()?'덕트 · 사물 20점':hasArtworks()?'벽면 작품 · 사물 20점':id==='nightshift'?`작품 · 가구 ${library.length}점`:'사물 20점';$('#search').placeholder=isGear()?'기자재 검색':'사물 검색';
 $('.left').dataset.gear=String(isGear());$('.left').setAttribute('aria-label',isGear()?'기자재 목록':'사물 목록');$('.right').setAttribute('aria-label',isGear()?'선택한 기자재 설정':'선택한 사물 설정');$('.stage').setAttribute('aria-label',isGear()?'기자재 배치 공간':'사물 배치 공간');
 $('#settings-eyebrow').textContent=isGear()?'GEAR SETTINGS':'OBJECT SETTINGS';$('#settings-title').textContent='배치 설정';
 $('#footer-help').textContent=isGear()?'위치, 방향, 스탠드 높이를 조정하세요. 투사 화면은 설계 검토용이며 실제 설치 전 현장 치수와 전원·케이블 동선을 확인하세요.':'위치와 거치 높이는 화면에서 바로 조정할 수 있습니다. 설치 전에는 실제 치수와 하중을 확인하세요.';
 document.title=`9FOREST Viewer · ${spaceName()} 공간`;if(!fromURL)syncSpaceURL(initial);
 setView('3d');restoreItems();renderCatalog();setSettingsMode('gear');$('#clear-layout').textContent=isGear()?'기자재 비우기':'배치 비우기';
}
function importLayout(data){data=upgradeLayout(data);const id=validateLayout(data);setSpace(id);if(isGear()){trackRig.restore(Number(data.version)<17&&isLegacyStageLighting(data.lighting)?stageLighting():data.lighting);applySpaceLighting();lightEditor.render();}if(room.station){loadStation(data.station);for(const d of ducts)if(normalizeDuct(d))drawDuct(d,false);}loadItems(layoutItems(data));loadDucts(hasDucts()?data.ducts||[]:[]);loadArtworks(hasArtworks()?data.artworks||[]:[]);return serializeLayout();}
renderCatalog();$('#search').addEventListener('input',renderCatalog);
$('#space-select').addEventListener('change',e=>{setSpace(e.target.value);toast(`${spaceName()} 공간을 불러왔습니다`);});
$('#save-layout').addEventListener('click',()=>{download(JSON.stringify(serializeLayout(),null,2),`9forest_${spaceId}_layout.json`,'application/json');toast('배치 파일을 저장했습니다');});
$('#load-layout').addEventListener('click',()=>$('#layout-file').click());$('#layout-file').addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file)return;try{const data=JSON.parse(await file.text());importLayout(data);const left=data.items.filter(it=>!byId.has(it?.type)).length;toast(`${spaceName()} 배치를 불러왔습니다${left?` · 목록에 없는 ${left}점 제외`:''}`);}catch(err){toast(err.message||'배치 파일을 읽지 못했습니다');}e.target.value='';});
$('#clear-layout').addEventListener('click',()=>{loadItems([]);loadDucts([]);loadArtworks([]);toast('배치를 비웠습니다');});
$('#export-png').addEventListener('click',()=>{flushHoses();gizmo.visible=false;renderer.render(scene,camera);const src=renderer.domElement,c=document.createElement('canvas');c.width=src.width;c.height=src.height;const ctx=c.getContext('2d');const dark=document.documentElement.dataset.theme==='dark';ctx.fillStyle=dark?'#17211d':'#e7ece5';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(src,0,0);ctx.fillStyle=dark?'#e8eee7':'#273c32';ctx.font='600 17px sans-serif';ctx.fillText(`9FOREST · ${spaceName()} 공간 배치`,25,34);const url=c.toDataURL('image/png');$('#export-image').src=url;$('#export-download').href=url;$('#export-download').download=`9forest_${spaceId}_layout.png`;$('#export-modal').hidden=false;});
$('#close-modal').addEventListener('click',()=>$('#export-modal').hidden=true);$('#export-modal').addEventListener('click',e=>{if(e.target.id==='export-modal')e.target.hidden=true;});document.addEventListener('keydown',e=>{if(e.key==='Escape')$('#export-modal').hidden=true;});
for(const b of $$('[data-view]'))b.addEventListener('click',()=>setView(b.dataset.view));for(const id of ['roof','structure','equipment','walls'])$('#'+id).addEventListener('change',updateRoom);
$('#unconfirmed').addEventListener('change',toggleUnconfirmed);
$('#power-lines').addEventListener('change',e=>{if(powerGroup)powerGroup.visible=e.target.checked;});
function syncLineToggles(){const audio=signalGroup?.getObjectByName('audio-lines'),video=signalGroup?.getObjectByName('video-lines');if(audio)audio.visible=$('#audio-lines').checked;if(video)video.visible=$('#video-lines').checked;}
for(const id of ['audio-lines','video-lines'])$('#'+id).addEventListener('change',syncLineToggles);
$('#lighting-open').addEventListener('click',()=>setSettingsMode('lighting'));
for(const b of $$('[data-settings-mode]'))b.addEventListener('click',()=>setSettingsMode(b.dataset.settingsMode));
$('#lighting-panel').addEventListener('focus-lamp',e=>{
 const l=trackRig.config.fixtures.find(l=>l.id===e.detail);if(!l)return;$('#roof').checked=false;setView('3d');
 const p=new THREE.Vector3(...railPoint(l.rail,l.t));controls.target.copy(p).add(new THREE.Vector3(0,0,-.15));camera3.position.copy(p).add(new THREE.Vector3(.75,-1.1,.7));controls.update();updateRoom();
 $('#stage-title').textContent=`${l.id} · 레일 조명`;$('#stage-subtitle').textContent='레일 위 위치와 빛의 방향을 조절하세요';
});
$('#walk-start').addEventListener('click',startWalk);$('#walk-stop').addEventListener('click',()=>stopWalk());$('#walk-pause').addEventListener('click',()=>{if(!walkState||walkState.finished)return;walkState.paused=!walkState.paused;$('#walk-pause').textContent=walkState.paused?'계속':'일시정지';$('#walk-detail').textContent=walkState.paused?'일시정지 · 눈높이 165cm':'이동 중 · 눈높이 165cm';});
$('#zoom-in').addEventListener('click',()=>{if(camera.isOrthographicCamera){camera.zoom*=1.2;camera.updateProjectionMatrix();}else camera.position.sub(controls.target).multiplyScalar(.82).add(controls.target);controls.update();});
$('#zoom-out').addEventListener('click',()=>{if(camera.isOrthographicCamera){camera.zoom/=1.2;camera.updateProjectionMatrix();}else camera.position.sub(controls.target).multiplyScalar(1.2).add(controls.target);controls.update();});$('#reset-view').addEventListener('click',()=>setView('3d'));
// Render cuts: suggested still compositions and progressive browser renders.
// Shots and renders share one crop (the frame guide), so the suggestion, the manual
// adjustment and the final image all show the same framing.
const pathRender=new PathRender($('#render-view'),()=>{const b=atob($('#oidn-weights').textContent.trim()),a=new Uint8Array(b.length);for(let i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a.buffer;});
const sightCaster=new THREE.Raycaster();sightCaster.firstHitOnly=true;
let shots=[],activeShot=-1,renderSky=null,rendering=false;
const renderAspect=()=>Number($('#render-aspect').value)||1.5;
const stageAspect=()=>{const s=$('.stage');return s.clientWidth/Math.max(1,s.clientHeight);};
const boxOf=o=>{const b=new THREE.Box3().setFromObject(o);return {x0:b.min.x,x1:b.max.x,y0:b.min.y,y1:b.max.y,z0:b.min.z,z1:b.max.z};};
function shotTargets(){
 const list=items.filter(it=>isGear()||!deskUnder(it)).map(it=>({id:it.uid,box:itemBox(it)}));
 for(const d of ducts)if(d.root)list.push({id:d.uid,box:boxOf(d.root.children[0]||d.root),weight:2});
 for(const a of artworks)list.push({id:a.uid,box:boxOf(a.root),weight:2});
 if(station?.enabled&&stationRoot)list.push({id:STATION_UID,box:boxOf(stationRoot)});
 return list;
}
function sightOccluders(){
 const walls=$('#walls').checked,structure=$('#structure').checked,equipment=$('#equipment').checked,unconfirmed=$('#unconfirmed').checked;
 const room=spaceMeshes.filter(m=>{const u=m.userData;return !u.replacedLighting&&!/glass/i.test(m.name)&&(walls||!(u.wall||u.internalWall))&&(structure||!u.isStructure)&&(equipment||!u.isEquipment)&&(unconfirmed||!u.unconfirmed);});
 const list=[...room,...artworks.map(a=>a.root),...items.map(i=>i.root),...ducts.map(d=>d.root).filter(Boolean),...(station?.enabled&&stationRoot?[stationRoot]:[])];
 for(const o of list)o.traverse(m=>{if(m.isMesh&&m.geometry&&!m.geometry.boundsTree)computeBoundsTree.call(m.geometry);});
 return list;
}
// Share of five sample points on the target that the camera sees directly.
function sightline(list){
 const origin=new THREE.Vector3(),dir=new THREE.Vector3();
 return (pos,t,samples=5)=>{
  const b=t.box,c=[(b.x0+b.x1)/2,(b.y0+b.y1)/2,(b.z0+b.z1)/2],dx=(b.x1-b.x0)*.3,dy=(b.y1-b.y0)*.3,dz=(b.z1-b.z0)*.3;
  const points=[c,[c[0]-dx,c[1],c[2]],[c[0]+dx,c[1],c[2]],[c[0],c[1]-dy,c[2]+dz],[c[0],c[1]+dy,c[2]+dz]].slice(0,samples);let seen=0;
  origin.set(...pos);
  for(const p of points){
   dir.set(...p).sub(origin);const len=dir.length();sightCaster.set(origin,dir.normalize());sightCaster.far=len;
   const hit=sightCaster.intersectObjects(list,true).find(h=>!h.object.userData.ductPad&&!h.object.userData.ductOutline);
   if(!hit||hit.distance>=len-.02){seen++;continue;}
   let node=hit.object;while(node.parent&&!node.userData.uid)node=node.parent;
   if(node.userData.uid===t.id)seen++;
  }
  return seen/points.length;
 };
}
// Share of frame rays that meet something within `far` of the lens.
function obstruction(list){
 const origin=new THREE.Vector3(),dir=new THREE.Vector3();
 return (pos,rays,far)=>{
  origin.set(...pos);let blocked=0;
  for(const r of rays){sightCaster.set(origin,dir.set(...r));sightCaster.far=far;if(sightCaster.intersectObjects(list,true).some(h=>!h.object.userData.ductPad&&!h.object.userData.ductOutline))blocked++;}
  return blocked/rays.length;
 };
}
function layoutFrameGuide(){
 const guide=$('#frame-guide'),stage=$('.stage');if(guide.hidden)return;
 const r=cropRect(stage.clientWidth,stage.clientHeight,renderAspect());
 Object.assign(guide.style,{left:r.x+'px',top:r.y+'px',width:r.width+'px',height:r.height+'px'});
}
new ResizeObserver(layoutFrameGuide).observe($('.stage'));
function setRenderOpen(open){
 if(open&&walkState){const p=cameraWalk.position.clone(),d=cameraWalk.getWorldDirection(new THREE.Vector3());stopWalk();setView('3d');setPose(p,p.clone().addScaledVector(d,2.5),cropFov(cameraWalk.fov,renderAspect(),stageAspect()));}
 else if(open&&view!=='3d')setView('3d');
 $('#render-panel').hidden=!open;$('#frame-guide').hidden=!open;$('#render-open').setAttribute('aria-pressed',String(open));$('.right').dataset.render=String(open);
 if(open){pathRender.warm();$('#settings-eyebrow').textContent='RENDER CUT';$('#settings-title').textContent='렌더 컷';$('.right').scrollTop=0;layoutFrameGuide();renderShotList();}else setSettingsMode(settingsMode);
}
function setPose(position,target,fov){
 camera3.fov=stageFov(fov,renderAspect(),stageAspect());camera3.updateProjectionMatrix();camera3.position.copy(position);controls.target.copy(target);controls.update();
 // An interior camera needs the ceiling for both the preview and the traced light.
 if(!$('#roof').disabled&&position.z<roofZ(position.y)&&canPlace(meta,position.x,position.y,0,0,.01))$('#roof').checked=true;
 updateRoom();
}
function applyShot(i){
 const s=shots[i];if(!s)return;if(view!=='3d')setView('3d');activeShot=i;
 setPose(new THREE.Vector3(...s.position),new THREE.Vector3(...s.target),s.fov);
 $('#stage-title').textContent=`${spaceName()} · 렌더 컷 ${i+1}`;$('#stage-subtitle').textContent=`${s.label} · ${s.visible}/${s.total} 보임 · 화각 ${Math.round(s.fov)}°`;
 renderShotList();
}
// Thumbnails come from the live renderer, cropped to the frame guide.
function shotThumbs(){
 const saved={position:camera3.position.clone(),target:controls.target.clone(),fov:camera3.fov,roof:$('#roof').checked};
 const a=renderAspect(),w=200,h=Math.round(w/a);
 for(const s of shots){
  camera3.fov=stageFov(s.fov,a,stageAspect());camera3.updateProjectionMatrix();camera3.position.set(...s.position);camera3.lookAt(...s.target);
  if(!$('#roof').disabled)$('#roof').checked=true;updateRoom();renderer.render(scene,camera3);
  const src=renderer.domElement,r=cropRect(src.width,src.height,a),c=document.createElement('canvas');c.width=w;c.height=h;
  c.getContext('2d').drawImage(src,r.x,r.y,r.width,r.height,0,0,w,h);s.thumb=c.toDataURL('image/jpeg',.82);
 }
 camera3.fov=saved.fov;camera3.updateProjectionMatrix();camera3.position.copy(saved.position);controls.target.copy(saved.target);$('#roof').checked=saved.roof;controls.update();updateRoom();
}
function renderShotList(){
 $('#shot-list').innerHTML=shots.map((s,i)=>`<button class="shot-card" data-shot="${i}" aria-pressed="${i===activeShot}"><img src="${s.thumb||''}" alt=""><span>컷 ${i+1} · ${esc(s.label)}<small>${s.visible}/${s.total} 보임 · 화각 ${Math.round(s.fov)}°</small></span></button>`).join('');
 for(const b of $$('[data-shot]'))b.addEventListener('click',()=>applyShot(Number(b.dataset.shot)));
}
function suggestShots(){
 const targets=shotTargets();
 if(!targets.length){shots=[];activeShot=-1;renderShotList();$('#shot-note').textContent=`먼저 ${isGear()?'기자재':'사물이나 덕트'}를 배치하세요.`;return;}
 const started=performance.now();
 const occluders=sightOccluders();
 shots=planShots({meta,targets,aspect:renderAspect(),count:4,ceilingAt:(x,y)=>roofZ(y),visibility:sightline(occluders),obstruction:obstruction(occluders)});
 if(!shots.length){renderShotList();$('#shot-note').textContent='카메라를 세울 빈 바닥이 부족합니다. 시점을 직접 잡아 렌더하세요.';return;}
 shotThumbs();applyShot(0);
 $('#shot-note').textContent=`${targets.length}${isGear()?'개':'점'}을 기준으로 구도 ${shots.length}개를 골랐습니다 (${Math.round(performance.now()-started)} ms). 화면을 드래그해 다듬을 수 있습니다.`;
}
// Window portals: an emitting rectangle just inside each exterior pane. Sky light
// that reaches the room only through small openings is far too noisy to find by
// sampling the whole sky, so the tracer samples these rectangles directly instead.
const GLASS=/D obscure glass|Glass_|glazing|skylight_glass/i;
function windowPortals(radiance){
 const lights=[],box=new THREE.Box3(),size=new THREE.Vector3(),c=new THREE.Vector3();
 for(const m of spaceMeshes){
  if(!m.visible||!GLASS.test(m.name))continue;
  box.setFromObject(m);box.getSize(size);box.getCenter(c);
  const axis=size.x<size.y?(size.x<size.z?'x':'z'):(size.y<size.z?'y':'z');if(size[axis]>.2)continue;
  const n=new THREE.Vector3();
  if(axis==='z')n.set(0,0,-1);
  else{
   n[axis]=1;const inside=s=>canPlace(meta,c.x+n.x*s*.5,c.y+n.y*s*.5,0,0,.01);
   const front=inside(1),back=inside(-1);if(front===back)continue;if(back)n.negate();
  }
  const emitted=m.material.emissive.r*m.material.emissiveIntensity;
  const [w,h]=axis==='z'?[size.x,size.y]:[axis==='x'?size.y:size.x,size.z];
  const light=new THREE.RectAreaLight(radiance.color,Math.max(radiance.level,emitted),w,h);
  light.up.set(...(axis==='z'?[0,1,0]:[0,0,1]));light.position.copy(c).addScaledVector(n,.02);light.lookAt(c.clone().add(n));
  lights.push(light);
 }
 return lights;
}
// Swap viewer-only helpers and lights the tracer cannot read for a capture state.
function stageForTrace(scene){
 const hidden=[],hemis=[],undo=[];const hide=o=>{if(o?.visible){o.visible=false;hidden.push(o);}};
 hide(grid);hide(roomShadows);hide(selectionBox);
 scene.traverse(o=>{if(o.userData.traceMaterial){const m=o.material;o.material=o.userData.traceMaterial;undo.push(()=>o.material=m);}});
 const chainVisible=o=>{for(let p=o;p;p=p.parent)if(!p.visible)return false;return true;};
 const lights=[];scene.traverse(o=>{if(o.isLight)lights.push(o);if(o.userData.ductPad||o.userData.ductOutline||o.userData.viewerOnly)hide(o);});
 for(const l of lights){if(l.isHemisphereLight){if(chainVisible(l))hemis.push(l);hide(l);}else if(!chainVisible(l)||!(l.intensity>0))hide(l);}
 renderSky?.dispose();renderSky=skyFrom(scene,hemis);
 const sky=renderSky.topColor,level=Math.max(sky.r,sky.g,sky.b);
 const portals=windowPortals({color:level>0?sky.clone().multiplyScalar(1/level):new THREE.Color(1,1,1),level});
 if(portals.length){
  scene.add(...portals);
  // The portals replace the glowing panes and the spots that faked their light.
  for(const m of spaceMeshes)if(GLASS.test(m.name)&&m.material.emissiveIntensity){const v=m.material.emissiveIntensity;m.material.emissiveIntensity=0;undo.push(()=>m.material.emissiveIntensity=v);}
  if(spaceId==='nightshift')for(const l of [windowLight,...windowSideLights])hide(l);
 }
 const prev={environment:scene.environment,environmentIntensity:scene.environmentIntensity,background:scene.background,backgroundIntensity:scene.backgroundIntensity},rot=[scene.environmentRotation.clone(),scene.backgroundRotation.clone()];
 Object.assign(scene,{environment:portals.length?null:renderSky,environmentIntensity:1,background:renderSky,backgroundIntensity:1});scene.environmentRotation.set(Math.PI/2,0,0);scene.backgroundRotation.set(Math.PI/2,0,0);
 return ()=>{for(const o of hidden)o.visible=true;for(const f of undo)f();for(const l of portals){scene.remove(l);l.dispose();}Object.assign(scene,prev);scene.environmentRotation.copy(rot[0]);scene.backgroundRotation.copy(rot[1]);};
}
async function startRender(){
 if(rendering)return;
 if(walkState)setRenderOpen(true);if(!camera.isPerspectiveCamera){toast('입체 시점에서 렌더할 수 있습니다');return;}
 const aspect=renderAspect(),long=Number($('#render-size').value),samples=Number($('#render-quality').value);
 const width=aspect>=1?long:Math.round(long*aspect),height=aspect>=1?Math.round(long/aspect):long;
 const cam=camera.clone();cam.aspect=aspect;cam.fov=cropFov(camera.fov,aspect,stageAspect());cam.updateProjectionMatrix();
 updateRoom();rendering=true;
 $('#render-modal').hidden=false;$('#render-download').hidden=true;$('#render-finish').hidden=false;$('#render-progress').value=0;$('#render-count').textContent='장면 준비 중';
 $('#render-title').textContent=`${spaceName()} · ${width} × ${height}`;
 const started=performance.now();
 try{
  const blob=await pathRender.start({scene,camera:cam,width,height,samples,exposure:Number($('#render-ev').value),stage:stageForTrace,onDenoise:()=>{$('#render-count').textContent='노이즈 제거 중 (OIDN)';},onProgress:(n,total,compiling)=>{$('#render-progress').value=Math.round(n/total*100);$('#render-count').textContent=compiling?'렌더러 준비 중 · 처음에는 1분 정도 걸릴 수 있습니다':`${n} / ${total} 샘플 · ${Math.round((performance.now()-started)/1000)}초`;}});
  if(!blob)return;
  const link=$('#render-download');if(link.href.startsWith('blob:'))URL.revokeObjectURL(link.href);
  link.href=URL.createObjectURL(blob);link.download=`9forest_${spaceId}_render_${activeShot>=0?`cut${activeShot+1}_`:''}${width}x${height}.png`;link.hidden=false;$('#render-finish').hidden=true;
  $('#render-count').textContent=`완료 · ${pathRender.samples} 샘플${pathRender.denoiser==='oidn'?' · AI 노이즈 제거':pathRender.denoiser?' · 노이즈 완화':''} · ${Math.round((performance.now()-started)/1000)}초`;
 }catch(err){console.error(err);$('#render-count').textContent=pathRender.lost?'GPU가 렌더를 중단했습니다. 페이지를 새로고침한 뒤 더 작은 크기로 시도하세요':'이 브라우저에서 렌더하지 못했습니다';toast('렌더 중 오류가 발생했습니다');}
 finally{rendering=false;}
}
function closeRenderModal(){pathRender.cancel();$('#render-modal').hidden=true;}
$('#render-open').addEventListener('click',()=>setRenderOpen($('#render-panel').hidden));$('#render-close').addEventListener('click',()=>setRenderOpen(false));
$('#shot-suggest').addEventListener('click',suggestShots);$('#render-start').addEventListener('click',startRender);
$('#render-aspect').addEventListener('change',()=>{const fov=cropFov(camera3.fov,Number($('#render-aspect').dataset.prev||1.5),stageAspect());$('#render-aspect').dataset.prev=$('#render-aspect').value;if(view==='3d'){camera3.fov=stageFov(fov,renderAspect(),stageAspect());camera3.updateProjectionMatrix();}layoutFrameGuide();if(shots.length)suggestShots();});
$('#render-finish').addEventListener('click',()=>pathRender.finish());$('#render-modal-close').addEventListener('click',closeRenderModal);
$('#render-modal').addEventListener('click',e=>{if(e.target.id==='render-modal')closeRenderModal();});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#render-modal').hidden)closeRenderModal();});
let initialSpace=spaceFromURL()??'nightshift';if(!spaceFromURL())try{const saved=localStorage.getItem('9forest_active_space_v1');if(Object.hasOwn(spaces,saved))initialSpace=saved;}catch{}
setSpace(initialSpace,{initial:true});$('#status').hidden=true;
let lastFrame=performance.now();function animate(now){requestAnimationFrame(animate);flushHoses();const projected=projectorRig.tick(now),baked=indirectRig.tick();if(!walkState&&!projected&&!baked&&now>drawUntil&&now-lastFrame<1000)return;if(gizmoTarget)placeGizmo();const dt=Math.min(.1,Math.max(0,(now-lastFrame)/1000));lastFrame=now;if(walkState)advanceWalk(dt,now);else controls.update();if(powerGroup||signalGroup)updateLabelScale([powerGroup,signalGroup],camera,labelSite);renderer.render(scene,camera);}animate(lastFrame);
window.nineforestLayout=window.nightshiftLayout={state:()=>({spaceId,view,selected,walking:!!walkState,walkProgress:walkState?walkState.time/walkState.plan.total:null,walkPeek:walkState?.peek?(walkState.peek.dragging?'dragging':'returning'):null,walkForward:walkState?cameraWalk.getWorldDirection(new THREE.Vector3()).toArray():null,walkAutoForward:walkState?new THREE.Vector3(0,0,-1).applyQuaternion(walkState.autoQuaternion).toArray():null,items:items.map(({type,mode,x,y,height,rotation,tiltX,tiltY,root})=>({type,mode,x,y,height,rotation,tiltX,tiltY,floorZ:root.position.z})),roomMeshes:spaceMeshes.length,renderTriangles:renderer.info.render.triangles}),add:addItem,select:(uid)=>select(uid),setView,setSpace,startWalk,stopWalk,clear:()=>{loadItems([]);loadDucts([]);loadArtworks([]);},artworks:()=>artworks.map(a=>({...serializeArtwork(a),wall:a.wallLabel,fits:a.fits,floorZ:a.root.position.z})),addArtwork:(type,params)=>addArtwork(type,params),focusArtwork:(i=0)=>artworks[i]&&focusArtwork(artworks[i]),wallAt:(x,y,z=1.45)=>{const h=nearestWall(wallMeshes,x,y,z,1.6);return h&&{point:h.point.toArray(),normal:h.normal.toArray(),wall:wallLabel(h.object),interior:!!interiorHit(h)};},setArtwork:(uid,patch)=>{const a=artworks.find(x=>x.uid===uid);if(!a)return null;Object.assign(a,patch);syncArtwork(a);return serializeArtwork(a);},addDuct:(params)=>addDuct(params),station:()=>station&&{...station,atOrigin:stationAtOrigin()},setStation:(s)=>{if(!station)return null;if(s.enabled===false||s.enabled===true&&!station.enabled){setStationEnabled(s.enabled);}if(Number.isFinite(s.rotation))station.rotation=((s.rotation%360)+360)%360;if(Number.isFinite(s.x)||Number.isFinite(s.y))moveStation(s.x??station.x,s.y??station.y);commitStation();return {...station};},ducts:()=>ducts.map(d=>({...serializeDuct(d),totals:d.plan.totals,conflicts:ductConflicts(d).map(it=>it.type)})),exportLayout:serializeLayout,randomLayout:(seed,options={})=>{if(options.count!=null)$('#random-count').value=options.count;if(options.source)$('#random-source').value=options.source;return applyRandomLayout(seed);},importLayout,shots:()=>shots.map(({thumb,...s})=>s),suggestShots,applyShot,renderInfo:()=>({samples:pathRender.samples,exposure:pathRender.exposure,rendering}),lighting:()=>trackRig.describe(),evenLighting:()=>defaultLighting(),indirect:()=>indirectRig.describe(),wessSun:()=>({visible:wessSun.visible,intensity:wessSun.intensity,direction:WESS_SUN_DIRECTION.toArray()}),projection:()=>projectorRig.describe(),signals:()=>({audio:!!signalGroup?.getObjectByName('audio-lines')?.visible,video:!!signalGroup?.getObjectByName('video-lines')?.visible,routes:signalRoutes.map(r=>({kind:r.kind,from:r.from.title,to:r.to.title,length:Math.round(r.length*100)/100,points:r.points}))}),labels:()=>{const out=[];for(const g of [powerGroup,signalGroup])g?.traverse(o=>{if(o.userData.flatLabel)out.push({text:o.userData.flatLabel.text,width:o.userData.flatLabel.width*o.scale.x,height:o.userData.flatLabel.height*o.scale.x,position:o.position.toArray(),scale:o.scale.x,rotation:o.rotation.z,visible:o.visible});});return out;},power:()=>({visible:!!powerGroup?.visible,outlets:outlets.map(o=>({id:o.id,point:o.point,normal:o.normal})),routes:powerRoutes.map(r=>({item:r.consumer.title,outlet:r.outlet.id,sockets:r.consumer.sockets,length:Math.round(r.length*100)/100,points:r.points}))}),projectWorld:(point)=>{const v=new THREE.Vector3(...point).project(camera),r=renderer.domElement.getBoundingClientRect();return {x:r.left+(v.x*.5+.5)*r.width,y:r.top+(-v.y*.5+.5)*r.height};},setCamera:(position,target,fov=39)=>{if(view!=='3d')setView('3d');camera3.fov=fov;camera3.updateProjectionMatrix();camera3.position.set(...position);controls.target.set(...target);controls.update();updateRoom();},cameraPose:()=>({position:camera.position.toArray(),quaternion:camera.quaternion.toArray(),target:controls.target.toArray()}),projectLamp:(id)=>{const l=trackRig.config.fixtures.find(l=>l.id===id);if(!l)return null;const v=new THREE.Vector3(...railPoint(l.rail,l.t)).add(new THREE.Vector3(0,0,-.145)).project(camera),r=renderer.domElement.getBoundingClientRect();return {x:r.left+(v.x*.5+.5)*r.width,y:r.top+(-v.y*.5+.5)*r.height};},selectedBounds:()=>{const it=selectedItem();if(!it)return null;it.root.updateMatrixWorld(true);const b=new THREE.Box3().setFromObject(it.model);return {min:b.min.toArray(),max:b.max.toArray()};},projectSelected:()=>{const it=selectedItem();if(!it)return null;const v=new THREE.Box3().setFromObject(it.model).getCenter(new THREE.Vector3()).project(camera),r=renderer.domElement.getBoundingClientRect();return {x:r.left+(v.x*.5+.5)*r.width,y:r.top+(-v.y*.5+.5)*r.height};}};
// Calls from scripts change the room too.
for(const [name,fn] of Object.entries(window.nineforestLayout))if(typeof fn==='function')window.nineforestLayout[name]=(...args)=>{wake();return fn(...args);};
