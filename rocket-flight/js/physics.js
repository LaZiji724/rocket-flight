import { CONFIG as C, clamp, lerp, DEG } from './config.js';

// 此模块不依赖渲染器或 DOM，可直接在 Node 中验证真实飞行，不使用预设轨迹。
export function solveOrbit(position, velocity, out = {}) {
  const rx = position[0], ry = position[1] + C.planetRadius, rz = position[2];
  const vx = velocity[0], vy = velocity[1], vz = velocity[2];
  const radius = Math.hypot(rx, ry, rz);
  const speed2 = vx * vx + vy * vy + vz * vz;
  const dot = rx * vx + ry * vy + rz * vz;
  const energy = speed2 / 2 - C.mu / radius;
  const a = Math.abs(energy) > 1e-9 ? -C.mu / (2 * energy) : Infinity;
  const factor = speed2 - C.mu / radius;
  const ex = (factor * rx - dot * vx) / C.mu;
  const ey = (factor * ry - dot * vy) / C.mu;
  const ez = (factor * rz - dot * vz) / C.mu;
  const eccentricity = Math.hypot(ex, ey, ez);
  // 抛物线极限用角动量形式避免 Infinity × 0；其余严格使用 a(1±e)。
  const hx = ry * vz - rz * vy, hy = rz * vx - rx * vz, hz = rx * vy - ry * vx;
  const periRadius = Number.isFinite(a) ? a * (1 - eccentricity) : (hx * hx + hy * hy + hz * hz) / (2 * C.mu);
  out.energy = energy;
  out.semiMajorAxis = a;
  out.eccentricity = eccentricity;
  out.periapsis = periRadius - C.planetRadius;
  out.apoapsis = eccentricity >= 1 ? Infinity : a * (1 + eccentricity) - C.planetRadius;
  out.ex = ex; out.ey = ey; out.ez = ez;
  out.hx = hx; out.hy = hy; out.hz = hz;
  return out;
}

export class FlightSimulation {
  constructor() {
    this.position = new Float64Array(3);
    this.velocity = new Float64Array(3);
    this.quaternion = new Float64Array(4);
    this.angularVelocity = new Float64Array(3);
    this.direction = new Float64Array(3);
    this.radial = new Float64Array(3);
    this.fuel = new Float64Array(2);
    this.orbit = {};
    this.events = [];
    this.reset();
  }

  reset() {
    this.position.set([0, C.padHeight, 0]);
    this.velocity.fill(0);
    this.quaternion.set([0, 0, 0, 1]);
    this.angularVelocity.fill(0);
    this.direction.set([0, 1, 0]);
    this.radial.set([0, 1, 0]);
    this.fuel.set([C.stage1.fuelMass, C.stage2.fuelMass]);
    this.events.length = 0;
    this.phase = 'READY'; this.stage = 0; this.time = 0;
    this.throttle = 1; this.effectiveThrottle = 0; this.engine = false;
    this.altitude = C.padHeight; this.speed = 0; this.verticalSpeed = 0; this.horizontalSpeed = 0;
    this.density = C.seaLevelDensity; this.dynamicPressure = 0; this.maxQ = 0; this.peakQ = 0;
    this.qDangerTime = 0; this.deltaV = 0; this.usedFuel = 0;
    this.liftedOff = false; this.sonicPassed = false; this.spacePassed = false; this.maxQPassed = false;
    this.emptyTime = -1; this.stagingTime = 0; this.failureReason = '';
    this.orbitTime = 0; this.orbitFuelFraction = 0; this.orbitDeltaV = 0;
    this.assist = false; this.guidancePitch = 0; this.guidanceMode = '垂直起飞';
    this.guidanceCoast = false;
    this.updateTelemetry();
  }

  get mass() { return (this.stage === 0 ? C.stage1.dryMass + this.fuel[0] : 0) + C.stage2.dryMass + this.fuel[1] + C.payloadMass; }
  get fuelFraction() { return (this.fuel[0] + this.fuel[1]) / (C.stage1.fuelMass + C.stage2.fuelMass); }
  get currentFuelFraction() { return this.fuel[this.stage] / (this.stage === 0 ? C.stage1.fuelMass : C.stage2.fuelMass); }
  get pitch() { return Math.acos(clamp(this.direction[0] * this.radial[0] + this.direction[1] * this.radial[1] + this.direction[2] * this.radial[2], -1, 1)) * DEG; }

  ignite() {
    if (this.phase !== 'READY') return false;
    this.phase = 'IGNITION'; this.engine = true; this.throttle = 1;
    this.events.push('IGNITION');
    return true;
  }

  separate() {
    if (this.stage !== 0 || this.phase === 'READY' || this.phase === 'FAIL' || this.phase === 'IGNITION') return false;
    this.stage = 1; this.phase = 'STAGING'; this.stagingTime = 0;
    this.engine = false; this.effectiveThrottle = 0;
    this.fuel[0] = 0;
    this.events.push('STAGING');
    return true;
  }

  nextStage() {
    if (this.stage === 0) return this.separate();
    if (this.phase === 'READY' || this.phase === 'FAIL' || this.fuel[1] <= 0 || this.phase === 'STAGING') return false;
    this.engine = true;
    if (this.throttle === 0) this.throttle = 1;
    return true;
  }

  fail(reason) {
    if (this.phase === 'FAIL' || this.phase === 'ORBIT') return;
    this.failureReason = reason; this.phase = 'FAIL'; this.engine = false; this.effectiveThrottle = 0;
    this.events.push('FAIL');
  }

  updateTelemetry() {
    const p = this.position, v = this.velocity;
    const radius = Math.hypot(p[0], p[1] + C.planetRadius, p[2]);
    this.radial[0] = p[0] / radius; this.radial[1] = (p[1] + C.planetRadius) / radius; this.radial[2] = p[2] / radius;
    this.altitude = radius - C.planetRadius;
    this.speed = Math.hypot(v[0], v[1], v[2]);
    this.verticalSpeed = v[0] * this.radial[0] + v[1] * this.radial[1] + v[2] * this.radial[2];
    this.horizontalSpeed = Math.sqrt(Math.max(0, this.speed ** 2 - this.verticalSpeed ** 2));
    this.density = this.altitude > C.atmosphereLimit ? 0 : C.seaLevelDensity * Math.exp(-Math.max(0, this.altitude) / C.scaleHeight);
    this.dynamicPressure = 0.5 * this.density * this.speed ** 2;
    this.mach = this.speed / Math.max(295, 340 - this.altitude * 0.003);
    const [x, y, z, w] = this.quaternion;
    this.direction[0] = 2 * (x * y - z * w);
    this.direction[1] = 1 - 2 * (x * x + z * z);
    this.direction[2] = 2 * (y * z + x * w);
    solveOrbit(p, v, this.orbit);
  }

  // 辅助领航只通过同一套角加速度与油门接口操纵；玩家可随时接管。
  calculateGuidance() {
    const h = this.altitude, vr = this.verticalSpeed, vh = this.horizontalSpeed;
    const radius = h + C.planetRadius;
    this.guidanceThrottle = 1;
    if (h < 350) this.guidancePitch = 0;
    else if (h < 12_000) this.guidancePitch = lerp(2, 34, clamp((h - 350) / 11_650, 0, 1));
    else if (h < 22_000) this.guidancePitch = lerp(34, 68, (h - 12_000) / 10_000);
    else {
      const maxAcceleration = (this.stage === 0 ? C.stage1.thrustVac : C.stage2.thrustVac) / this.mass;
      const climbTarget = clamp((C.guidanceTargetAltitude - h) * C.guidanceAltitudeGain, -80, C.guidanceMaxClimbSpeed);
      const radialAcceleration = clamp(C.mu / (radius * radius) - vh * vh / radius + (climbTarget - vr) * C.guidanceVelocityGain, -maxAcceleration * 0.85, maxAcceleration * 0.85);
      const targetRadius = C.planetRadius + C.guidanceTargetAltitude;
      const horizontalTarget = Math.sqrt(C.mu / targetRadius) * targetRadius / radius;
      const tangentialAcceleration = clamp((horizontalTarget - vh) * C.guidanceHorizontalGain, 0, Math.sqrt(Math.max(0, maxAcceleration ** 2 - radialAcceleration ** 2)));
      this.guidancePitch = Math.atan2(tangentialAcceleration, radialAcceleration) * DEG;
      this.guidanceThrottle = clamp(Math.hypot(radialAcceleration, tangentialAcceleration) / maxAcceleration, 0, 1);
    }
    if (this.dynamicPressure > 27_000 && h < 35_000) this.guidanceThrottle = Math.min(this.guidanceThrottle, clamp(0.78 - (this.dynamicPressure - 29_000) / 50_000, 0.4, 0.88));
    this.guidanceMode = h < 350 ? '垂直起飞' : h < 50_000 ? '重力转弯' : h < 95_000 ? '建立水平速度' : '近圆轨道注入';
  }

  guidance(dt) {
    this.calculateGuidance();
    this.throttle = this.guidanceThrottle;
    const radial = this.radial, v = this.velocity;
    let tx = v[0] - radial[0] * this.verticalSpeed;
    let ty = v[1] - radial[1] * this.verticalSpeed;
    let tz = v[2] - radial[2] * this.verticalSpeed;
    if (this.horizontalSpeed < 3) { tx = 1 - radial[0] ** 2; ty = -radial[0] * radial[1]; tz = -radial[0] * radial[2]; }
    const tl = Math.hypot(tx, ty, tz) || 1;
    const c = Math.cos(this.guidancePitch / DEG), sn = Math.sin(this.guidancePitch / DEG);
    const dx = radial[0] * c + tx / tl * sn;
    const dy = radial[1] * c + ty / tl * sn;
    const dz = radial[2] * c + tz / tl * sn;
    const dir = this.direction;
    let cx = dir[1] * dz - dir[2] * dy;
    let cy = dir[2] * dx - dir[0] * dz;
    let cz = dir[0] * dy - dir[1] * dx;
    const crossLength = Math.hypot(cx, cy, cz);
    const angle = Math.atan2(crossLength, clamp(dir[0] * dx + dir[1] * dy + dir[2] * dz, -1, 1));
    const scale = crossLength > 1e-7 ? clamp(angle * 1.7, 0, C.maxAngularSpeed * 0.8) / crossLength : 0;
    cx *= scale; cy *= scale; cz *= scale;
    // 世界角速度转换到箭体坐标，切换辅助时亦能从任意偏航/滚转姿态恢复。
    const q = this.quaternion, x = -q[0], y = -q[1], z = -q[2], w = q[3];
    const ux = 2 * (y * cz - z * cy), uy = 2 * (z * cx - x * cz), uz = 2 * (x * cy - y * cx);
    const targetX = cx + w * ux + y * uz - z * uy;
    const targetY = cy + w * uy + z * ux - x * uz;
    const targetZ = cz + w * uz + x * uy - y * ux;
    const av = this.angularVelocity;
    av[0] += clamp((targetX - av[0]) * 2.5, -C.angularAcceleration, C.angularAcceleration) * dt;
    av[1] += clamp((targetY - av[1]) * 2.5, -C.angularAcceleration, C.angularAcceleration) * dt;
    av[2] += clamp((targetZ - av[2]) * 2.5, -C.angularAcceleration, C.angularAcceleration) * dt;
  }

  step(dt, controls = null) {
    if (this.phase === 'READY' || this.phase === 'FAIL') return;
    this.time += dt;
    if (this.phase === 'IGNITION') {
      this.throttle = 1;
      if (this.time >= C.ignitionDuration) { this.phase = 'ASCENT'; this.events.push('ASCENT'); }
    }
    if (this.phase === 'STAGING') {
      this.stagingTime += dt;
      if (this.stagingTime >= C.stageIgnitionDelay) { this.engine = true; this.phase = 'ASCENT'; this.events.push('SECOND_IGNITION'); }
    }
    if (this.assist && this.phase !== 'ORBIT') this.guidance(dt);
    else {
      if (controls && this.phase !== 'IGNITION') {
        const rate = C.throttleRate * (controls.fine ? C.fineThrottleMultiplier : 1);
        this.throttle = clamp(this.throttle + controls.throttle * rate * dt, 0, 1);
        if (controls.full) { this.throttle = 1; this.engine = true; }
        if (controls.cut) this.throttle = 0;
        this.angularVelocity[0] += controls.yaw * C.angularAcceleration * dt;
        this.angularVelocity[1] += controls.roll * C.angularAcceleration * dt;
        this.angularVelocity[2] -= controls.pitch * C.angularAcceleration * dt;
      }
      const damping = Math.exp(-C.angularDamping * dt);
      for (let i = 0; i < 3; i++) this.angularVelocity[i] *= damping;
    }
    const av = this.angularVelocity, q = this.quaternion;
    for (let i = 0; i < 3; i++) av[i] = clamp(av[i], -C.maxAngularSpeed, C.maxAngularSpeed);
    const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
    q[0] += 0.5 * (qw * av[0] + qy * av[2] - qz * av[1]) * dt;
    q[1] += 0.5 * (qw * av[1] + qz * av[0] - qx * av[2]) * dt;
    q[2] += 0.5 * (qw * av[2] + qx * av[1] - qy * av[0]) * dt;
    q[3] += -0.5 * (qx * av[0] + qy * av[1] + qz * av[2]) * dt;
    const ql = Math.hypot(q[0], q[1], q[2], q[3]);
    for (let i = 0; i < 4; i++) q[i] /= ql;
    this.updateTelemetry();
    const st = this.stage === 0 ? C.stage1 : C.stage2;
    const vacuum = clamp(1 - this.density / C.seaLevelDensity, 0, 1);
    const ignitionRamp = this.phase === 'IGNITION' ? clamp(this.time / C.ignitionDuration, 0, 1) : 1;
    this.effectiveThrottle = this.engine && this.fuel[this.stage] > 0 ? this.throttle * ignitionRamp : 0;
    let thrust = lerp(st.thrustSL, st.thrustVac, vacuum) * this.effectiveThrottle;
    const isp = lerp(st.ispSL, st.ispVac, vacuum);
    const requestedFuel = thrust / (isp * C.surfaceGravity) * dt;
    const used = Math.min(this.fuel[this.stage], requestedFuel);
    if (requestedFuel > 0) thrust *= used / requestedFuel;
    const mass = this.mass - used * 0.5;
    this.fuel[this.stage] -= used;
    this.usedFuel += used;
    this.deltaV += thrust / mass * dt;
    if (this.fuel[this.stage] <= 0) {
      this.engine = false;
      if (this.stage === 0 && this.emptyTime < 0) this.emptyTime = this.time;
    }
    const drag = 0.5 * this.density * this.speed ** 2 * C.dragCoefficient * C.referenceArea;
    const radius = this.altitude + C.planetRadius;
    const gravity = C.mu / (radius * radius);
    const p = this.position, v = this.velocity;
    for (let i = 0; i < 3; i++) {
      const accel = this.direction[i] * thrust / mass - this.radial[i] * gravity - (this.speed > 1e-6 ? v[i] / this.speed * drag / mass : 0);
      v[i] += accel * dt;
    }
    if (!this.liftedOff) {
      if (v[1] > 0.015) { this.liftedOff = true; this.events.push('LIFTOFF'); }
      else { v.fill(0); p.set([0, C.padHeight, 0]); }
    }
    if (this.liftedOff) for (let i = 0; i < 3; i++) p[i] += v[i] * dt;
    this.updateTelemetry();
    this.peakQ = Math.max(this.peakQ, this.dynamicPressure);
    if (this.dynamicPressure > this.maxQ) this.maxQ = this.dynamicPressure;
    if (!this.maxQPassed && this.maxQ > 5_000 && this.dynamicPressure < this.maxQ - .01) { this.maxQPassed = true; this.events.push('MAX_Q'); }
    if (!this.sonicPassed && this.mach >= 1) { this.sonicPassed = true; this.events.push('SONIC'); }
    if (!this.spacePassed && this.altitude >= C.spaceAltitude) { this.spacePassed = true; this.events.push('SPACE'); }
    this.qDangerTime = this.dynamicPressure > C.criticalQ ? this.qDangerTime + dt : 0;
    if (this.qDangerTime >= C.criticalQDuration) this.fail('结构解体');
    if (this.liftedOff && this.altitude <= 0) this.fail('坠毁');
    if (this.stage === 0 && this.emptyTime >= 0 && this.time - this.emptyTime >= C.autoSeparationDelay) this.separate();
    if (this.phase !== 'FAIL' && this.phase !== 'ORBIT' && this.orbit.periapsis >= C.targetPeriapsis && this.orbit.eccentricity < 1) {
      this.phase = 'ORBIT'; this.orbitTime = this.time; this.orbitFuelFraction = this.fuelFraction; this.orbitDeltaV = this.deltaV;
      this.throttle = 0; this.effectiveThrottle = 0; this.events.push('ORBIT');
    }
  }
}
