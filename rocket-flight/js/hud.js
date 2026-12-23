import { CONFIG as C, CAMERA_NAMES, clamp } from './config.js';

const PHASE_NAMES = { READY: '待命', IGNITION: '点火程序', ASCENT: '动力飞行', STAGING: '级间分离', ORBIT: '在轨运行', FAIL: '任务终止' };
export function formatTime(seconds) {
  const t = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
const number = (n, decimals = 0) => Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : '∞';

export class HUD {
  constructor(onAction, onMode) {
    this.nodes = new Map(); this.lastText = new Map(); this.toastTimers = new Set();
    document.querySelectorAll('[id]').forEach((node) => this.nodes.set(node.id, node));
    document.querySelectorAll('[data-action]').forEach((button) => button.addEventListener('click', () => onAction(button.dataset.action)));
    document.querySelectorAll('[data-mode]').forEach((button) => button.addEventListener('click', () => onMode(button.dataset.mode === 'assist')));
    this.help = this.nodes.get('help-dialog'); this.result = this.nodes.get('result-panel');
    this.help.addEventListener('cancel', (e) => { e.preventDefault(); onAction('close'); });
    this.help.addEventListener('click', (e) => { if (e.target === this.help) { const b = this.help.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) onAction('close'); } });
    this._guidanceKey = '';
  }
  el(id) { return this.nodes.get(id); }
  text(id, value) { if (this.lastText.get(id) !== value) { this.el(id).textContent = value; this.lastText.set(id, value); } }
  html(id, value) { if (this.lastText.get(id) !== value) { this.el(id).innerHTML = value; this.lastText.set(id, value); } }
  width(id, fraction) { this.el(id).style.width = `${clamp(fraction, 0, 1) * 100}%`; }

  setMode(assist) {
    this.el('manual-mode').classList.toggle('active', !assist); this.el('assisted-mode').classList.toggle('active', assist);
    this.el('manual-mode').setAttribute('aria-pressed', String(!assist)); this.el('assisted-mode').setAttribute('aria-pressed', String(assist));
    this.el('assist-button').classList.toggle('active', assist);
    this.html('assist-button', `辅助领航：${assist ? '开启' : '关闭'} <kbd>G</kbd>`);
  }

  setMuted(muted) {
    this.el('mute-button').classList.toggle('muted', muted);
    this.el('mute-button').setAttribute('aria-label', muted ? '开启声音' : '静音');
    this.el('mute-button').setAttribute('aria-pressed', String(muted));
  }

  ready(remaining) {
    const ready = remaining <= 0;
    this.el('launch-button').disabled = !ready;
    this.text('launch-label', ready ? '点火，出发' : `系统自检 · ${Math.ceil(remaining)}`);
    this.text('ready-label', ready ? '全部系统就绪' : '飞行系统自检');
    this.text('mission-time', `T − 00:0${ready ? 0 : Math.ceil(remaining)}`);
    this.text('dock-status', ready ? '已获发射许可' : '等待发射许可');
    this.el('ready-indicator').style.background = ready ? 'var(--mint)' : 'var(--yellow)';
  }

  update(sim, view) {
    const s = sim;
    this.text('altitude', (Math.max(0, s.altitude) / 1000).toFixed(s.altitude < 100_000 ? 3 : 2));
    this.text('velocity', number(s.speed)); this.html('mach', `${s.mach.toFixed(2)} <small>Ma</small>`);
    this.html('vertical-speed', `${number(s.verticalSpeed)} <small>m/s</small>`);
    this.html('horizontal-speed', `${number(s.horizontalSpeed)} <small>m/s</small>`);
    this.text('phase-label', `${s.stage === 0 ? '一级' : '二级'}火箭 · ${PHASE_NAMES[s.phase]}`);
    this.text('stage-number', s.stage === 0 ? '01 / 02' : '02 / 02');
    if (s.phase !== 'READY') this.text('mission-time', `T + ${formatTime(s.time)}`);
    const orbitVisible = s.liftedOff && s.speed > 3;
    this.html('apoapsis', `${orbitVisible ? number(s.orbit.apoapsis / 1000, 1) : '—'}<small> km</small>`);
    this.html('periapsis', `${orbitVisible ? number(s.orbit.periapsis / 1000, 1) : '—'}<small> km</small>`);
    const progress = s.phase === 'ORBIT' ? 1 : s.phase === 'READY' ? 0 : clamp(s.altitude / C.targetPeriapsis, 0, 1) * .4 + clamp(s.horizontalSpeed / 2_050, 0, 1) * .35 + clamp(s.orbit.periapsis / C.targetPeriapsis, 0, 1) * .25;
    this.width('orbit-progress', progress);
    this.text('orbit-progress-text', s.phase === 'READY' ? '等待起飞' : s.phase === 'ORBIT' ? '轨道已建立' : `${Math.min(99, Math.floor(progress * 100))}%`);
    const eccentricity = Number.isFinite(s.orbit.eccentricity) ? clamp(s.orbit.eccentricity, 0, 1) : 1;
    this.el('orbit-path').setAttribute('ry', String(s.phase === 'READY' ? 37 : 49 - eccentricity * 31));
    const orbitAngle = (s.time * .03 - .5);
    this.el('orbit-dot').setAttribute('cx', String(120 + Math.cos(orbitAngle) * 85)); this.el('orbit-dot').setAttribute('cy', String(73 + Math.sin(orbitAngle) * 42));
    this.html('throttle', `${Math.round(s.throttle * 100)}<small>%</small>`); this.width('throttle-bar', s.throttle);
    const f1 = s.fuel[0] / C.stage1.fuelMass, f2 = s.fuel[1] / C.stage2.fuelMass;
    this.width('fuel1-bar', f1); this.width('fuel2-bar', f2);
    this.text('fuel1', s.stage > 0 ? '已分离' : `${Math.ceil(f1 * 100)}%`); this.text('fuel2', `${Math.ceil(f2 * 100)}%`);
    this.el('fuel1-indicator').style.background = s.stage > 0 ? '#50645a' : 'var(--mint)';
    this.text('engine-status', s.phase === 'READY' ? '引擎待命' : s.effectiveThrottle > .01 ? '引擎工作中' : s.fuel[s.stage] <= 0 ? '燃料耗尽' : '引擎关闭');
    this.html('pressure', `${(s.dynamicPressure / 1000).toFixed(2)}<small> kPa</small>`);
    const danger = s.dynamicPressure > C.criticalQ && s.phase !== 'FAIL', warning = s.dynamicPressure > C.warningQ && !danger;
    this.el('pressure-panel').classList.toggle('q-yellow', warning); this.el('pressure-panel').classList.toggle('q-red', danger);
    this.text('q-status', danger ? '结构危险' : warning ? '动压偏高' : '结构安全');
    this.el('q-gauge').style.strokeDasharray = `${clamp(s.dynamicPressure / 60_000, 0, 1) * 100} 100`;
    this.el('q-needle').style.transform = `rotate(${clamp(s.dynamicPressure / 60_000, 0, 1) * 155}deg)`;
    this.el('warning').hidden = !danger;
    if (danger) this.text('warning-detail', `立即按 S 收油门 · 解体倒计时 ${(C.criticalQDuration - s.qDangerTime).toFixed(1)} s`);
    this.html('time-button', `${view.timeScale}× <kbd>T</kbd>`); this.html('camera-button', `${CAMERA_NAMES[view.cameraMode]} <kbd>C</kbd>`);
    this.text('fps', `${view.fps} 帧/秒`); this.text('particle-count', `粒子 ${3_000 + view.particles} / 3900`);
    this.text('pitch-reading', `${Math.round(s.pitch)}°`);
    if (!s.assist) s.calculateGuidance();
    this.text('pitch-target', `建议 ${Math.round(s.guidancePitch)}°`);
    const q = s.quaternion; const roll = Math.atan2(2 * (q[3] * q[1] + q[0] * q[2]), 1 - 2 * (q[1] ** 2 + q[2] ** 2));
    this.el('attitude-horizon').style.transform = `rotate(${roll}rad) translateY(${clamp(s.pitch, 0, 180) * .38}px)`;
    this.setMode(s.assist);
    const inFlight = s.phase !== 'READY';
    this.el('launch-card').hidden = inFlight;
    this.el('attitude-panel').hidden = !inFlight || s.phase === 'FAIL';
    this.el('flight-guidance').hidden = !inFlight || s.phase === 'FAIL';
    document.body.classList.toggle('in-flight', inFlight);
    this.text('dock-status', s.phase === 'READY' ? (view.ready ? '已获发射许可' : '等待发射许可') : s.phase === 'FAIL' ? '任务终止 · 按 R 重来' : s.phase === 'ORBIT' ? '轨道稳定 · 继续探索' : s.assist ? '辅助领航正在驾驶' : '手动驾驶 · 姿态辅助开启');
    this.text('connection-label', s.altitude >= C.spaceAltitude ? '深空连接正常' : '地面连接正常');
    document.querySelectorAll('[data-step]').forEach((node) => {
      const step = Number(node.dataset.step), current = s.phase === 'ORBIT' ? 4 : s.stage > 0 ? 3 : s.altitude > 10_000 ? 1 : 0;
      node.classList.toggle('current', step === current); node.classList.toggle('done', step < current);
    });
    this.guide(s);
  }

  guide(s) {
    let title, text;
    if (s.phase === 'ORBIT') { title = '欢迎来到引力的另一面'; text = '按 C 环绕观察 · W / Z 可继续点火 · R 开始新的任务'; }
    else if (s.phase === 'IGNITION') { title = '点火程序启动'; text = '发动机推力建立中，油门锁定 100%。'; }
    else if (s.phase === 'STAGING') { title = '一级已分离，二级准备点火'; text = '级间锁释放，0.4 秒后自动启动二级发动机。'; }
    else if (s.dynamicPressure > 30_000) { title = '收油门，降低动压'; text = `按 S 减小油门，建议约 ${Math.round(s.guidanceThrottle * 100)}% · 保持姿态，安全通过 Max-Q`; }
    else if (s.fuel[s.stage] <= 0) { title = '推进剂耗尽，保持滑行'; text = s.stage === 0 ? '一级即将自动分离。' : '持续观察近地点；若轨迹与地面相交，请按 R 重新出发。'; }
    else if (s.time < 3) { title = '已离开发射台'; text = '保持垂直爬升，让火箭建立初始速度。'; }
    else if (s.altitude < 350) { title = '准备开始重力转弯'; text = '按住 ↓ 逐步倾斜，接近建议倾角后松键；角速度会自动衰减。'; }
    else if (s.altitude < 50_000) { title = s.assist ? '辅助领航 · 重力转弯' : '让推力逐渐指向地平线'; text = `当前倾角 ${Math.round(s.pitch)}°，建议 ${Math.round(s.guidancePitch)}° · 按住 ↓ 转弯，松键稳定`; }
    else if (s.altitude < 95_000) { title = '进入太空，建立水平速度'; text = `建议倾角 ${Math.round(s.guidancePitch)}° · 远地点接近 115 km 后逐渐收油门`; }
    else { title = '轨道注入 · 抬高近地点'; text = `近地点 ${number(s.orbit.periapsis / 1000, 1)} km / 目标 90 km · 建议倾角 ${Math.round(s.guidancePitch)}°`; }
    this.text('guidance-title', title); this.text('guidance-text', text); this.text('guidance-badge', s.assist && s.phase !== 'ORBIT' ? '自动驾驶中 · G 或飞行控制键接管' : '飞行指引');
  }

  toast(title, description = '', icon = '↗') {
    const region = this.el('toast-region');
    while (region.children.length >= 2) region.firstElementChild.remove();
    const node = document.createElement('div'); node.className = 'toast';
    const symbol = document.createElement('span'); symbol.textContent = icon;
    const copy = document.createElement('div'), heading = document.createElement('strong'), detail = document.createElement('p');
    heading.textContent = title; detail.textContent = description; copy.append(heading, detail); node.append(symbol, copy); region.append(node);
    const timer = setTimeout(() => { node.classList.add('exiting'); const cleanup = setTimeout(() => { node.remove(); this.toastTimers.delete(cleanup); }, 260); this.toastTimers.add(cleanup); this.toastTimers.delete(timer); }, 2500);
    this.toastTimers.add(timer);
  }

  showResult(sim) {
    const success = sim.phase === 'ORBIT'; this.result.hidden = false; this.result.classList.toggle('failed', !success);
    const fraction = success ? sim.orbitFuelFraction : sim.fuelFraction;
    const stars = fraction > .3 ? 3 : fraction > .12 ? 2 : 1;
    this.text('result-emblem', success ? '✦' : '△'); this.text('result-eyebrow', success ? '任务完成 ／ 001' : '任务复盘 ／ 001');
    this.text('result-title', success ? '欢迎来到轨道。' : `任务失败：${sim.failureReason}`);
    this.text('result-description', success ? '你的航迹，已经环绕这颗星球。' : sim.failureReason === '结构解体' ? '动压超过 45 kPa 持续 3 秒。下次在 Max-Q 前适当收油门。' : '航迹与星球表面相交。下次更早转弯，并保留足够水平速度。');
    this.text('result-stars', success ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '☆☆☆');
    this.el('result-stars').setAttribute('aria-label', success ? `${stars} 星评价` : '任务未完成');
    this.text('result-time', formatTime(success ? sim.orbitTime : sim.time));
    this.html('result-dv', `${number(success ? sim.orbitDeltaV : sim.deltaV)} <small>m/s</small>`);
    this.html('result-fuel', `${(fraction * 100).toFixed(1)}<small>%</small>`);
    this.text('result-orbit', success ? `近地点 ${(sim.orbit.periapsis / 1000).toFixed(1)} km · 远地点 ${number(sim.orbit.apoapsis / 1000, 1)} km` : `最高动压 ${(sim.peakQ / 1000).toFixed(2)} kPa · 终止高度 ${(sim.altitude / 1000).toFixed(2)} km`);
    this.html('observe-button', success ? '继续环绕观察 <span>↗</span>' : '查看飞行现场 <span>↗</span>');
  }

  toggleHelp() { if (this.help.open) this.help.close(); else this.help.showModal(); document.body.classList.toggle('paused', this.help.open); }
  close() { if (this.help.open) { this.help.close(); document.body.classList.remove('paused'); } else this.result.hidden = true; }
  reset() {
    for (const timer of this.toastTimers) clearTimeout(timer); this.toastTimers.clear(); this.el('toast-region').replaceChildren();
    if (this.help.open) this.help.close(); this.result.hidden = true; this.el('warning').hidden = true;
    document.body.classList.remove('in-flight', 'paused');
  }
}
