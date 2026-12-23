// 物理单位统一为米、千克、秒。所有可调参数集中在此。
// 验收校准：一级推力 +15%，比冲 -10%，其余火箭参数不变。
// 原始配置垂直全油门的峰值动压只有 33.47 kPa；校准后可持续超过 45 kPa，
// 确保猛推会结构解体。起飞总质量仍为 526 t，辅助领航约 320 s 入轨。
export const CONFIG = Object.freeze({
  planetRadius: 500_000,
  surfaceGravity: 9.8,
  mu: 9.8 * 500_000 ** 2,
  seaLevelDensity: 1.225,
  scaleHeight: 8_500,
  atmosphereLimit: 50_000,
  spaceAltitude: 80_000,
  targetPeriapsis: 90_000,
  dragCoefficient: 0.35,
  rocketDiameter: 3.7,
  rocketHeight: 52,
  referenceArea: Math.PI * (3.7 / 2) ** 2,
  padHeight: 6,
  stage1: Object.freeze({ dryMass: 28_000, fuelMass: 380_000, thrustSL: 8_050_000, thrustVac: 8_970_000, ispSL: 216, ispVac: 243 }),
  stage2: Object.freeze({ dryMass: 10_000, fuelMass: 100_000, thrustSL: 1_300_000, thrustVac: 1_300_000, ispSL: 330, ispVac: 330 }),
  payloadMass: 8_000,
  ignitionDuration: 1.2,
  flameRamp: 0.8,
  autoSeparationDelay: 1,
  stageIgnitionDelay: 0.4,
  debrisLifetime: 8,
  angularAcceleration: 6 * Math.PI / 180,
  angularDamping: 1.1,
  maxAngularSpeed: 13 * Math.PI / 180,
  throttleRate: 1 / 1.2,
  fineThrottleMultiplier: 0.15,
  warningQ: 35_000,
  criticalQ: 45_000,
  criticalQDuration: 3,
  fixedDt: 1 / 120,
  maxSubsteps: 40,
  timeScales: Object.freeze([1, 2, 5]),
  starCount: 3_000,
  effectParticleCount: 900, // 全场景 Points 总数 = 3000 + 900 = 3900，小于 4000。
  maxPixelRatio: 1.5,
  bloomThreshold: 0.85,
  bloomStrength: 0.6,
  bloomRadius: 0.4,
  hudFrequency: 15,
  countdownSeconds: 3,
  guidanceTargetAltitude: 115_000,
  guidanceAltitudeGain: 0.015,
  guidanceVelocityGain: 0.07,
  guidanceMaxClimbSpeed: 450,
  guidanceHorizontalGain: 0.06,
});

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const DEG = 180 / Math.PI;
export const CAMERA_NAMES = Object.freeze(['追逐镜头', '地面机位', '自由环绕']);
