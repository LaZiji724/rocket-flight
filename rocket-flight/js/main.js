import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CONFIG as C, clamp, lerp, smoothstep, CAMERA_NAMES } from './config.js';
import { FlightSimulation } from './physics.js';
import { InputController } from './input.js';
import { FlightAudio } from './audio.js';
import { World } from './world.js';
import { Rocket } from './rocket.js';
import { Effects } from './effects.js';
import { HUD } from './hud.js';

const viewport = document.querySelector('#viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, C.maxPixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .92;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.info.autoReset = false;
renderer.domElement.setAttribute('aria-label', '三维火箭发射场，可切换到自由环绕后用鼠标探索');
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
// 官方程序环境提供 PBR 反射，没有任何外部环境贴图。
const environmentGenerator = new THREE.PMREMGenerator(renderer);
const environmentScene = new RoomEnvironment();
const environmentTarget = environmentGenerator.fromScene(environmentScene, .04);
scene.environment = environmentTarget.texture;
environmentScene.dispose(); environmentGenerator.dispose();
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, .5, 10_000_000);
const controls = new OrbitControls(camera, renderer.domElement); controls.enabled = false;
controls.enableDamping = true; controls.dampingFactor = .08; controls.minDistance = C.planetRadius * 1.045; controls.maxDistance = C.planetRadius * 9;
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), C.bloomStrength, C.bloomRadius, C.bloomThreshold);
composer.addPass(bloom); composer.addPass(new OutputPass());

const simulation = new FlightSimulation();
const world = new World(scene, renderer);
const rocket = new Rocket(scene);
const effects = new Effects(scene, rocket);
const audio = new FlightAudio();
const hud = new HUD(handleAction, setAssist);
const input = new InputController(handleAction);
const origin = new THREE.Vector3(), previousOrigin = new THREE.Vector3(), originDelta = new THREE.Vector3();
const desiredCamera = new THREE.Vector3(), desiredTarget = new THREE.Vector3(), followOffset = new THREE.Vector3(), followTarget = new THREE.Vector3();
const cameraWorld = new THREE.Vector3(), targetWorld = new THREE.Vector3(), shake = new THREE.Vector3();
const bodyQuaternion = new THREE.Quaternion(), radialQuaternion = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0), radial = new THREE.Vector3(), temp = new THREE.Vector3();
const view = { cameraMode: 0, timeScale: 1, fps: 60, particles: 0, ready: false };
let cameraMode = 0, timeScaleIndex = 0, accumulator = 0, lastFrame = performance.now();
let elapsed = 0, readyElapsed = 0, lastCountdown = 4, hudClock = 0, fpsClock = 0, fpsFrames = 0, lowFpsSamples = 0;
let cameraSnap = true, contextLost = false, flashAmount = 0, disposed = false;
hud.setMuted(audio.muted); hud.setMode(false);
window.addEventListener('pointerdown', () => audio.unlock(), { passive: true });
window.addEventListener('keydown', () => audio.unlock());

function setAssist(enabled) {
  if (simulation.phase === 'FAIL') return;
  simulation.assist = enabled; hud.setMode(enabled);
  if (simulation.phase !== 'READY') hud.toast(enabled ? '辅助领航已接管' : '已交回手动驾驶', enabled ? '姿态与油门自动调整；按飞行控制键随时接管。' : '跟随推荐倾角，留意动压与近地点。', enabled ? '✦' : '↗');
}

function handleAction(action) {
  audio.unlock();
  // 手册打开时冻结飞行，关闭手册后不保留按键，避免误触。
  if (hud?.help.open && !['help', 'close', 'mute', 'reset'].includes(action)) return;
  switch (action) {
    case 'ignite':
      if (simulation.phase !== 'READY') break;
      if (readyElapsed < C.countdownSeconds) { hud.toast('飞行系统自检中', '三声确认后即可点火。', '·'); break; }
      simulation.ignite(); processEvents(); break;
    case 'stage':
      if (simulation.phase === 'READY') hud.toast('等待起飞', '请先按 B 点火。', '·');
      else if (!simulation.nextStage()) hud.toast('当前无法分级', simulation.phase === 'IGNITION' ? '请等待点火程序结束。' : simulation.fuel[simulation.stage] <= 0 ? '当前级推进剂已耗尽。' : '级间切换正在进行。', '·');
      processEvents(); break;
    case 'manual':
      if (simulation.assist && simulation.phase !== 'READY' && simulation.phase !== 'FAIL') setAssist(false);
      break;
    case 'full-throttle':
      if (simulation.phase !== 'IGNITION' && simulation.phase !== 'FAIL') {
        simulation.throttle = 1;
        if (simulation.phase !== 'READY' && simulation.phase !== 'STAGING' && simulation.fuel[simulation.stage] > 0) simulation.engine = true;
      }
      break;
    case 'cut-throttle':
      if (simulation.phase !== 'IGNITION' && simulation.phase !== 'FAIL') simulation.throttle = 0;
      break;
    case 'assist': setAssist(!simulation.assist); break;
    case 'camera':
      cameraMode = (cameraMode + 1) % 3; controls.enabled = cameraMode === 2; cameraSnap = true;
      hud.toast(CAMERA_NAMES[cameraMode], cameraMode === 2 ? '鼠标拖动旋转，滚轮缩放。目标锁定地心。' : cameraMode === 1 ? '来自勤务塔顶部的固定机位。' : '平滑跟随箭体，速度越快视野越开阔。', '◎'); break;
    case 'time': timeScaleIndex = (timeScaleIndex + 1) % C.timeScales.length; hud.toast(`时间加速 ${C.timeScales[timeScaleIndex]}×`, '物理始终按每秒 120 次的固定步长计算。', '◷'); break;
    case 'mute': hud.setMuted(audio.toggle()); break;
    case 'help': hud.toggleHelp(); input.clear(); accumulator = 0; break;
    case 'close': hud.close(); input.clear(); accumulator = 0; break;
    case 'dismiss-result': hud.result.hidden = true; break;
    case 'reset': reset(); break;
  }
  hudClock = 1;
}

function processEvents() {
  while (simulation.events.length) {
    const event = simulation.events.shift();
    switch (event) {
      case 'IGNITION': audio.ignition(); hud.toast('点火序列启动', '苍穹一号，允许起飞。', '↑'); break;
      case 'LIFTOFF': hud.toast('起飞！', '离开发射台，保持稳定爬升。', '↑'); break;
      case 'SONIC': audio.milestone(); hud.toast('突破音障', '马赫数 1.0，正在穿越稠密大气。', '↗'); break;
      case 'MAX_Q': audio.milestone(); hud.toast('通过 Max-Q', `最大动压 ${(simulation.maxQ / 1000).toFixed(2)} kPa，气动载荷开始降低。`, '◇'); break;
      case 'STAGING': rocket.separate(simulation); audio.separation(); hud.toast('MECO · 一级分离', '一级发动机关机，二级将在 0.4 秒后点火。', '⇡'); break;
      case 'SECOND_IGNITION': audio.ignition(); hud.toast('二级发动机启动', '继续建立水平速度，抬升轨道近地点。', '↑'); break;
      case 'SPACE': audio.milestone(); hud.toast('进入太空（卡门线）', '海拔 80 km。欢迎来到星空之下。', '✦'); break;
      case 'ORBIT': audio.success(); hud.showResult(simulation); break;
      case 'FAIL': rocket.explode(simulation); effects.explosion(simulation); audio.explosion(); flashAmount = 1; hud.showResult(simulation); break;
    }
  }
}

function reset() {
  const assist = simulation.assist;
  simulation.reset(); simulation.assist = assist; rocket.reset(); effects.reset(); audio.reset(); hud.reset(); input.clear();
  cameraMode = 0; controls.enabled = false; timeScaleIndex = 0; accumulator = 0; readyElapsed = 0; lastCountdown = 4;
  flashAmount = 0; cameraSnap = true; hudClock = 1; hud.setMode(assist);
  document.querySelector('#flash').style.opacity = '0';
}

function updateCamera(dt) {
  bodyQuaternion.fromArray(simulation.quaternion);
  radial.fromArray(simulation.radial); radialQuaternion.setFromUnitVectors(up, radial);
  const p = simulation.position;
  origin.set(p[0], p[1], p[2]); originDelta.copy(origin).sub(previousOrigin);
  if (cameraMode === 2) {
    if (cameraSnap) {
      desiredCamera.copy(radial).multiplyScalar((C.planetRadius + Math.max(simulation.altitude, 100_000)) * 2.8);
      desiredCamera.z += C.planetRadius * .75;
      desiredCamera.y -= C.planetRadius;
      camera.position.copy(desiredCamera).sub(origin);
      camera.fov = 48; camera.updateProjectionMatrix();
    } else camera.position.sub(originDelta);
    controls.target.set(-origin.x, -C.planetRadius - origin.y, -origin.z);
    camera.up.copy(up); controls.update();
  } else if (cameraMode === 1) {
    cameraWorld.set(-12, 69, 18);
    targetWorld.set(0, simulation.stage === 0 ? 27 : 43, 0).applyQuaternion(bodyQuaternion); targetWorld.x += p[0]; targetWorld.y += p[1]; targetWorld.z += p[2];
    camera.position.copy(cameraWorld).sub(origin); camera.up.copy(up); camera.lookAt(temp.copy(targetWorld).sub(origin));
    const distance = cameraWorld.distanceTo(targetWorld);
    camera.fov = clamp(2 * Math.atan(48 / Math.max(45, distance)) * 180 / Math.PI, 1.5, 64); camera.updateProjectionMatrix();
  } else {
    const ready = simulation.phase === 'READY';
    if (ready) {
      const angle = elapsed * .027;
      desiredCamera.set(Math.cos(angle) * 79 + Math.sin(angle) * 106, 32, Math.cos(angle) * 106 - Math.sin(angle) * 79);
      desiredTarget.set(0, 18, 0);
    } else {
      desiredCamera.set(simulation.stage === 0 ? 62 : 31, simulation.stage === 0 ? -4 : -2, simulation.stage === 0 ? 84 : 46).applyQuaternion(bodyQuaternion);
      desiredTarget.set(0, simulation.stage === 0 ? 25 : 42, 0).applyQuaternion(bodyQuaternion);
    }
    if (cameraSnap) { followOffset.copy(desiredCamera); followTarget.copy(desiredTarget); }
    else { const damping = 1 - Math.exp(-dt * 3.5); followOffset.lerp(desiredCamera, damping); followTarget.lerp(desiredTarget, damping); }
    cameraWorld.set(p[0], p[1], p[2]).add(followTarget).add(followOffset);
    targetWorld.set(p[0], p[1], p[2]).add(followTarget);
    camera.position.copy(cameraWorld).sub(origin);
    camera.up.copy(radial);
    effects.shake(simulation, elapsed, shake); camera.position.add(shake);
    camera.lookAt(temp.copy(targetWorld).sub(origin));
    const targetFov = ready ? 45 : lerp(60, 72, smoothstep(0, 2_200, simulation.speed));
    camera.fov = cameraSnap ? targetFov : lerp(camera.fov, targetFov, 1 - Math.exp(-dt * 2)); camera.updateProjectionMatrix();
  }
  cameraSnap = false; previousOrigin.copy(origin);
}

function physicsStep(dt, flightControls) { simulation.step(dt, flightControls); processEvents(); }

function frame(now) {
  if (disposed) return;
  requestAnimationFrame(frame);
  const wallDt = Math.max(0, (now - lastFrame) / 1000);
  const realDt = Math.min(.066, wallDt); lastFrame = now;
  if (contextLost) return;
  const paused = hud.help.open || document.hidden;
  const timeScale = C.timeScales[timeScaleIndex]; const gameDt = paused ? 0 : realDt * timeScale;
  if (!paused) elapsed += realDt;
  if (simulation.phase === 'READY' && !paused) {
    readyElapsed += realDt;
    const countdown = Math.max(0, Math.ceil(C.countdownSeconds - readyElapsed));
    if (countdown !== lastCountdown) { if (countdown > 0) audio.countdown(); lastCountdown = countdown; }
    hud.ready(Math.max(0, C.countdownSeconds - readyElapsed));
  }
  if (!paused && simulation.phase !== 'READY' && simulation.phase !== 'FAIL') {
    accumulator = Math.min(accumulator + gameDt, C.fixedDt * C.maxSubsteps);
    const flightControls = input.read(); let steps = 0;
    while (accumulator >= C.fixedDt && steps < C.maxSubsteps) { physicsStep(C.fixedDt, flightControls); accumulator -= C.fixedDt; steps++; }
  }
  updateCamera(paused ? 0 : realDt);
  rocket.sync(simulation, origin);
  world.orbitVisible = cameraMode === 2;
  world.update(simulation, origin, camera, gameDt);
  const effectDt = simulation.phase === 'READY' ? (paused ? 0 : realDt) : gameDt;
  rocket.updateDebris(effectDt, origin); effects.update(effectDt, simulation, origin, camera, elapsed);
  audio.update(simulation, realDt, paused);
  flashAmount = Math.max(0, flashAmount - realDt * 3); document.querySelector('#flash').style.opacity = String(flashAmount * .85);
  fpsClock += wallDt; fpsFrames++;
  if (fpsClock >= 1) {
    view.fps = Math.round(fpsFrames / fpsClock); fpsFrames = 0; fpsClock = 0;
    if (view.fps < 49 && !document.hidden) lowFpsSamples++; else lowFpsSamples = 0;
    if (lowFpsSamples >= 3 && renderer.getPixelRatio() > .85) {
      renderer.setPixelRatio(Math.max(.85, renderer.getPixelRatio() - .25)); composer.setPixelRatio(renderer.getPixelRatio()); resize(); lowFpsSamples = 0;
    }
  }
  hudClock += realDt;
  if (hudClock > 1 / C.hudFrequency) {
    view.cameraMode = cameraMode; view.timeScale = timeScale; view.particles = effects.activeCount; view.ready = readyElapsed >= C.countdownSeconds;
    hud.update(simulation, view); hudClock = 0;
  }
  renderer.info.reset(); composer.render();
}

function resize() { const w = innerWidth, h = innerHeight; camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h); composer.setSize(w, h); }
window.addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => { lastFrame = performance.now(); accumulator = 0; input.clear(); });
renderer.domElement.addEventListener('webglcontextlost', (event) => { event.preventDefault(); contextLost = true; audio.update(simulation, 0, true); hud.toast('三维渲染暂停', '显卡上下文暂时丢失，恢复后自动继续。', '△'); });
renderer.domElement.addEventListener('webglcontextrestored', () => { contextLost = false; lastFrame = performance.now(); accumulator = 0; resize(); });
window.addEventListener('pagehide', () => {
  disposed = true; renderer.dispose(); composer.dispose(); controls.dispose(); environmentTarget.dispose();
  if (audio.context) audio.context.close().catch(() => {});
}, { once: true });

// 明确开启诊断参数才暴露验证接口；快进仍调用完全相同的 120 Hz 物理与事件处理。
if (new URLSearchParams(location.search).has('debug')) {
  window.__flight = Object.freeze({ simulation, renderer, scene, camera, world, rocket, effects, hud, input, audio, handleAction,
    advance(seconds, flightControls = null) { for (let i = 0; i < Math.round(seconds / C.fixedDt); i++) physicsStep(C.fixedDt, flightControls); },
    snapshot() { return { phase: simulation.phase, stage: simulation.stage, time: simulation.time, altitude: simulation.altitude, speed: simulation.speed, pitch: simulation.pitch, periapsis: simulation.orbit.periapsis, apoapsis: simulation.orbit.apoapsis, fuel: [...simulation.fuel], q: simulation.dynamicPressure, maxQ: simulation.maxQ, fps: view.fps, cameraMode, timeScale: C.timeScales[timeScaleIndex], triangles: renderer.info.render.triangles, drawCalls: renderer.info.render.calls, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, particleBudget: C.starCount + C.effectParticleCount, pixelRatio: renderer.getPixelRatio() }; },
  });
}

resize(); updateCamera(0); rocket.sync(simulation, origin); world.update(simulation, origin, camera, 0);
renderer.compile(scene, camera); composer.render();
document.querySelector('#loading').classList.add('loaded');
setTimeout(() => { document.querySelector('#loading').hidden = true; }, 550);
lastFrame = performance.now(); requestAnimationFrame(frame);
