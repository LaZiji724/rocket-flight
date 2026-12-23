import assert from 'node:assert/strict';
import { CONFIG as C } from '../js/config.js';
import { FlightSimulation, solveOrbit } from '../js/physics.js';

const dt = C.fixedDt;
const emptyControls = { pitch: 0, yaw: 0, roll: 0, throttle: 0, fine: false, full: false, cut: false };
function advance(s, seconds, controls = null) { for (let i = 0; i < Math.round(seconds / dt); i++) s.step(dt, controls); }
let passed = 0;
function check(name, fn) { fn(); passed++; console.log(`通过 ${passed}：${name}`); }

check('圆轨道：能量、偏心率与远近地点解算', () => {
  const r = C.planetRadius + 100_000, v = Math.sqrt(C.mu / r);
  const o = solveOrbit([0, 100_000, 0], [v, 0, 0]);
  assert.ok(Math.abs(o.periapsis - 100_000) < 1e-6);
  assert.ok(Math.abs(o.apoapsis - 100_000) < 1e-6);
  assert.ok(o.eccentricity < 1e-10);
});

check('椭圆轨道与双曲线轨道', () => {
  const rp = 600_000, ra = 650_000, a = (rp + ra) / 2;
  const o = solveOrbit([0, rp - C.planetRadius, 0], [Math.sqrt(C.mu * (2 / rp - 1 / a)), 0, 0]);
  assert.ok(Math.abs(o.periapsis - 100_000) < 1e-6);
  assert.ok(Math.abs(o.apoapsis - 150_000) < 1e-6);
  const hyperbolic = solveOrbit([0, 100_000, 0], [Math.sqrt(2 * C.mu / rp) * 1.1, 0, 0]);
  assert.ok(hyperbolic.eccentricity > 1);
  assert.equal(hyperbolic.apoapsis, Infinity);
  assert.ok(Math.abs(hyperbolic.periapsis - 100_000) < 1e-6);
});

check('526 吨起飞质量、推重比、点火锁油门、3 秒内离台', () => {
  const s = new FlightSimulation(); assert.equal(s.mass, 526_000);
  assert.ok(C.stage1.thrustSL / (s.mass * C.surfaceGravity) > 1.2);
  assert.equal(s.ignite(), true); assert.equal(s.ignite(), false);
  advance(s, .8, { ...emptyControls, throttle: -1, cut: true });
  assert.equal(s.throttle, 1); assert.equal(s.phase, 'IGNITION');
  advance(s, 2.2); assert.equal(s.phase, 'ASCENT'); assert.ok(s.liftedOff); assert.ok(s.altitude > C.padHeight);
});

check('手动油门、微调、姿态控制与松键阻尼', () => {
  const s = new FlightSimulation(); s.ignite(); advance(s, 2);
  advance(s, 1.2, { ...emptyControls, throttle: -1, fine: true });
  assert.ok(Math.abs(s.throttle - .85) < .001);
  advance(s, 1.2, { ...emptyControls, throttle: 1 }); assert.equal(s.throttle, 1);
  advance(s, 2, { ...emptyControls, pitch: 1, yaw: .5, roll: .25 });
  assert.ok(s.pitch > 3); const rate = Math.hypot(...s.angularVelocity);
  advance(s, 3, emptyControls); assert.ok(Math.hypot(...s.angularVelocity) < rate * .05);
  assert.ok(Math.abs(Math.hypot(...s.quaternion) - 1) < 1e-10);
});

check('手动分离、丢弃旧级质量、延时二级点火', () => {
  const s = new FlightSimulation(); assert.equal(s.nextStage(), false); s.ignite(); advance(s, 3);
  const oldMass = s.mass; assert.equal(s.nextStage(), true); assert.equal(s.stage, 1); assert.equal(s.phase, 'STAGING');
  assert.ok(s.mass < oldMass - C.stage1.dryMass); assert.equal(s.engine, false);
  advance(s, .39); assert.equal(s.engine, false); advance(s, .03); assert.equal(s.engine, true); assert.equal(s.phase, 'ASCENT');
});

check('持续垂直全油门：真实动压触发 3 秒结构解体', () => {
  const s = new FlightSimulation(); s.ignite();
  for (let i = 0; i < 120 * 120 && s.phase !== 'FAIL'; i++) s.step(dt);
  assert.equal(s.phase, 'FAIL'); assert.equal(s.failureReason, '结构解体');
  assert.ok(s.qDangerTime >= 3); assert.ok(s.peakQ > C.criticalQ); assert.equal(s.effectiveThrottle, 0);
});

check('离台后关机：自由落体触地导致坠毁', () => {
  const s = new FlightSimulation(); s.ignite(); advance(s, 5);
  for (let i = 0; i < 120 * 60 && s.phase !== 'FAIL'; i++) s.step(dt, { ...emptyControls, cut: true });
  assert.equal(s.phase, 'FAIL'); assert.equal(s.failureReason, '坠毁'); assert.ok(s.altitude <= 0);
});

let flightReport;
check('辅助领航完整任务：3–6 分钟、自动分级、80 km、近圆轨道、燃料与结算', () => {
  const s = new FlightSimulation(); s.assist = true; s.ignite();
  for (let i = 0; i < 120 * 400 && !['ORBIT', 'FAIL'].includes(s.phase); i++) s.step(dt);
  assert.equal(s.phase, 'ORBIT'); assert.ok(s.time >= 180 && s.time <= 360);
  assert.ok(s.orbit.periapsis >= 90_000); assert.ok(s.orbit.eccentricity < .06);
  assert.ok(s.maxQ < C.warningQ); assert.ok(s.fuelFraction > .12);
  for (const event of ['IGNITION', 'LIFTOFF', 'SONIC', 'MAX_Q', 'STAGING', 'SECOND_IGNITION', 'SPACE', 'ORBIT']) assert.ok(s.events.includes(event), event);
  assert.equal(s.stage, 1); assert.equal(s.fuel[0], 0); assert.equal(s.throttle, 0);
  flightReport = { time: s.time, periapsis: s.orbit.periapsis, apoapsis: s.orbit.apoapsis, eccentricity: s.orbit.eccentricity, fuelFraction: s.fuelFraction, deltaV: s.deltaV, maxQ: s.maxQ };
  const orbitEnergy = s.orbit.energy; advance(s, 120);
  assert.equal(s.phase, 'ORBIT'); assert.ok(s.altitude > 89_000);
  assert.ok(Math.abs((s.orbit.energy - orbitEnergy) / orbitEnergy) < 1e-4);
  const fuel = s.fuel[1]; advance(s, .3, { ...emptyControls, full: true }); assert.ok(s.fuel[1] < fuel);
});

check('重置清除任务、燃料、轨道、事件与姿态状态', () => {
  const s = new FlightSimulation(); s.assist = true; s.ignite(); advance(s, 150); s.reset();
  assert.equal(s.phase, 'READY'); assert.equal(s.stage, 0); assert.equal(s.time, 0);
  assert.equal(s.mass, 526_000); assert.deepEqual([...s.quaternion], [0, 0, 0, 1]);
  assert.equal(s.events.length, 0); assert.equal(s.liftedOff, false); assert.equal(s.qDangerTime, 0);
  assert.equal(s.assist, false); assert.equal(s.deltaV, 0);
});

check('手动指引可行性：离散键盘信号每 0.25 秒跟随建议，6 分钟内入轨', () => {
  const s = new FlightSimulation(); s.ignite();
  const controls = { ...emptyControls };
  for (let i = 0; i < 120 * 400 && !['ORBIT', 'FAIL'].includes(s.phase); i++) {
    if (i % 30 === 0) {
      s.calculateGuidance();
      const targetAngle = Math.atan2(s.radial[0], s.radial[1]) + s.guidancePitch * Math.PI / 180;
      const currentAngle = Math.atan2(s.direction[0], s.direction[1]);
      // 只使用真实键盘可产生的 -1 / 0 / +1，提前松键抵消角速度惯性。
      const error = Math.atan2(Math.sin(targetAngle - currentAngle), Math.cos(targetAngle - currentAngle)) + s.angularVelocity[2] * 1.4;
      controls.pitch = Math.abs(error) < .4 * Math.PI / 180 ? 0 : Math.sign(error);
      const throttleError = s.guidanceThrottle - s.throttle;
      controls.throttle = Math.abs(throttleError) < .008 ? 0 : Math.sign(throttleError);
    }
    s.step(dt, controls);
  }
  assert.equal(s.assist, false); assert.equal(s.phase, 'ORBIT');
  assert.ok(s.time >= 180 && s.time <= 360);
  assert.ok(s.orbit.periapsis >= C.targetPeriapsis); assert.ok(s.maxQ < C.warningQ);
});

check('粒子预算与固定步长边界', () => {
  assert.ok(C.starCount + C.effectParticleCount <= 4000);
  assert.equal(C.fixedDt, 1 / 120); assert.equal(C.maxSubsteps, 40);
  assert.ok(C.maxSubsteps * C.fixedDt >= 5 / 60);
});

console.log(`\n${passed} 项验证全部通过。`);
console.log(JSON.stringify(flightReport, null, 2));
