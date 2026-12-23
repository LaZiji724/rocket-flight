const ACTIONS = { KeyB: 'ignite', Space: 'stage', KeyC: 'camera', KeyT: 'time', KeyM: 'mute', KeyH: 'help', KeyR: 'reset', KeyG: 'assist', KeyZ: 'full-throttle', KeyX: 'cut-throttle', Escape: 'close' };
const FLIGHT_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyS', 'KeyZ', 'KeyX', 'KeyQ', 'KeyE', 'KeyA', 'KeyD']);

export class InputController {
  constructor(onAction) {
    this.keys = new Set();
    this.controls = { pitch: 0, yaw: 0, roll: 0, throttle: 0, fine: false, full: false, cut: false };
    this.onAction = onAction;
    window.addEventListener('keydown', (event) => {
      if (event.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
      if (FLIGHT_KEYS.has(event.code)) event.preventDefault();
      this.keys.add(event.code);
      if (!event.repeat && ACTIONS[event.code]) this.onAction(ACTIONS[event.code]);
      if (!event.repeat && FLIGHT_KEYS.has(event.code) && event.code !== 'Space') this.onAction('manual');
    });
    window.addEventListener('keyup', (event) => { this.keys.delete(event.code); });
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => this.clear());
  }

  read() {
    const k = this.keys, c = this.controls;
    c.pitch = Number(k.has('ArrowDown')) - Number(k.has('ArrowUp'));
    c.yaw = Number(k.has('ArrowRight')) - Number(k.has('ArrowLeft'));
    c.roll = Number(k.has('KeyE') || k.has('KeyD')) - Number(k.has('KeyQ') || k.has('KeyA'));
    c.throttle = Number(k.has('KeyW')) - Number(k.has('KeyS'));
    c.fine = k.has('ShiftLeft') || k.has('ShiftRight');
    c.full = k.has('KeyZ'); c.cut = k.has('KeyX');
    return c;
  }

  clear() { this.keys.clear(); this.read(); }
}
