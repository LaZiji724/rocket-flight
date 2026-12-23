import * as THREE from 'three';
import { CONFIG as C, clamp, lerp } from './config.js';
import { softTexture } from './world.js';

export class Effects {
  constructor(scene, rocket) {
    this.scene = scene; this.rocket = rocket;
    this.count = C.effectParticleCount; this.cursor = 0; this.emitDebt = 0; this.groundDebt = 0; this.ventDebt = 0;
    this.positions = new Float64Array(this.count * 3); this.velocities = new Float64Array(this.count * 3);
    this.life = new Float32Array(this.count); this.lifetime = new Float32Array(this.count); this.kind = new Uint8Array(this.count);
    this.sizes = new Float32Array(this.count); this.drawPositions = new Float32Array(this.count * 3);
    this.colors = new Float32Array(this.count * 3); this.alphas = new Float32Array(this.count); this.drawSizes = new Float32Array(this.count);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.drawPositions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('particleColor', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('particleAlpha', new THREE.BufferAttribute(this.alphas, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('particleSize', new THREE.BufferAttribute(this.drawSizes, 1).setUsage(THREE.DynamicDrawUsage));
    this.particleMaterial = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { map: { value: softTexture() }, pixelScale: { value: 500 } },
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec3 particleColor;attribute float particleAlpha;attribute float particleSize;
        uniform float pixelScale;varying vec4 vColor;void main(){vColor=vec4(particleColor,particleAlpha);
        vec4 mv=modelViewMatrix*vec4(position,1.0);gl_PointSize=clamp(particleSize*pixelScale/max(1.0,-mv.z),1.0,180.0);gl_Position=projectionMatrix*mv;
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <logdepthbuf_pars_fragment>
        uniform sampler2D map;varying vec4 vColor;void main(){
        #include <logdepthbuf_fragment>
        float a=texture2D(map,gl_PointCoord).a*vColor.a;if(a<0.008)discard;gl_FragColor=vec4(vColor.rgb,a);}`,
    });
    this.particles = new THREE.Points(geometry, this.particleMaterial); this.particles.frustumCulled = false; scene.add(this.particles);
    this._nozzle = new THREE.Vector3(); this._direction = new THREE.Vector3(); this._q = new THREE.Quaternion();
    this._cameraLocal = new THREE.Quaternion(); this._inverse = new THREE.Quaternion();
    this.activeCount = 0; this.makeFlame();
  }

  makeFlame() {
    this.flame = new THREE.Group(); this.rocket.root.add(this.flame);
    const cone = new THREE.ConeGeometry(1, 1, 24, 1, true);
    this.outerMaterial = this.flameMaterial(new THREE.Color(1.4, .25, .025), .48);
    this.coreMaterial = this.flameMaterial(new THREE.Color(.09, .8, 1.7), .8);
    this.outer = new THREE.Mesh(cone, this.outerMaterial); this.flame.add(this.outer);
    this.core = new THREE.Mesh(cone, this.coreMaterial); this.flame.add(this.core);
    const hotMat = this.flameMaterial(new THREE.Color(1.9, 1.5, .9), .75);
    this.hotMaterial = hotMat;
    this.hot = new THREE.Mesh(cone, hotMat); this.flame.add(this.hot);
    const c = document.createElement('canvas'); c.width = 64; c.height = 128; const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 64, 128); g.addColorStop(0, 'rgba(150,235,255,0)'); g.addColorStop(.5, '#f4ffff'); g.addColorStop(1, 'rgba(150,235,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(32, 0); ctx.lineTo(58, 64); ctx.lineTo(32, 128); ctx.lineTo(6, 64); ctx.closePath(); ctx.fill();
    const diamondMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: new THREE.Color(.8, 1.4, 2), transparent: true, opacity: .55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const diamondGeo = new THREE.PlaneGeometry(1.25, 2.3); this.diamonds = [];
    for (let i = 0; i < 5; i++) { const d = new THREE.Mesh(diamondGeo, diamondMat); this.flame.add(d); this.diamonds.push(d); }
    this.flameLight = new THREE.PointLight(0xffa14f, 0, 90, 1.4); this.flameLight.position.y = -3; this.flame.add(this.flameLight);
    this.flame.visible = false;
  }

  flameMaterial(color, opacity) {
    return new THREE.ShaderMaterial({
      uniforms: { flameColor: { value: color }, flameOpacity: { value: opacity }, time: { value: 0 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec2 flameUv;void main(){flameUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <logdepthbuf_pars_fragment>
        uniform vec3 flameColor;uniform float flameOpacity;uniform float time;varying vec2 flameUv;
        void main(){
        #include <logdepthbuf_fragment>
        float fade=smoothstep(0.0,0.4,flameUv.y)*pow(flameUv.y,0.45);
        float turbulence=0.75+0.15*sin(flameUv.y*42.0-time*34.0+sin(flameUv.x*39.0))+0.1*sin(flameUv.y*89.0+time*51.0);
        float alpha=flameOpacity*fade*turbulence;
        gl_FragColor=vec4(flameColor*(0.6+flameUv.y*0.4),alpha);}`,
    });
  }

  spawn(x, y, z, vx, vy, vz, size, lifetime, kind = 0) {
    const i = this.cursor, k = i * 3; this.cursor = (i + 1) % this.count;
    this.positions[k] = x; this.positions[k + 1] = y; this.positions[k + 2] = z;
    this.velocities[k] = vx; this.velocities[k + 1] = vy; this.velocities[k + 2] = vz;
    this.life[i] = this.lifetime[i] = lifetime; this.sizes[i] = size; this.kind[i] = kind;
  }

  explosion(sim) {
    const p = sim.position;
    for (let i = 0; i < 240; i++) {
      const a = Math.random() * Math.PI * 2, y = Math.random() * 2 - 1, r = Math.sqrt(1 - y * y), speed = 10 + Math.random() * 65;
      this.spawn(p[0], p[1] + 17, p[2], Math.cos(a) * r * speed + sim.velocity[0] * .15, y * speed + sim.velocity[1] * .15, Math.sin(a) * r * speed + sim.velocity[2] * .15, 2 + Math.random() * 5, .5 + Math.random() * 2.5, i < 100 ? 2 : 3);
    }
  }

  update(dt, sim, origin, camera, elapsed) {
    const throttle = sim.effectiveThrottle;
    const vacuum = clamp(1 - sim.density / C.seaLevelDensity, 0, 1);
    const expansion = 1 + 2.5 * vacuum;
    this.flame.visible = throttle > .005 && sim.phase !== 'FAIL';
    this.flame.position.y = sim.stage === 0 ? 0 : 31.2;
    if (this.flame.visible) {
      const ignitionFade = sim.phase === 'IGNITION' ? clamp(sim.time / C.flameRamp, 0, 1) : 1;
      const flicker = 1 + Math.sin(elapsed * 59) * .055 + Math.sin(elapsed * 113) * .025;
      const length = (3 + throttle * 33) * flicker;
      const radius = (sim.stage === 0 ? 1.5 : 1.05) * expansion * Math.sqrt(throttle);
      this.outer.scale.set(radius, length, radius); this.outer.position.y = -length / 2;
      this.core.scale.set(radius * .43, length * .7, radius * .43); this.core.position.y = -length * .35;
      this.hot.scale.set(radius * .3, length * .21, radius * .3); this.hot.position.y = -length * .105;
      this.outerMaterial.uniforms.flameOpacity.value = lerp(.6, .19, vacuum) * Math.min(1, throttle * 3) * ignitionFade;
      this.coreMaterial.uniforms.flameOpacity.value = (.58 + flicker * .12) * ignitionFade;
      this.hotMaterial.uniforms.flameOpacity.value = .75 * ignitionFade;
      this.outerMaterial.uniforms.time.value = elapsed;
      this.coreMaterial.uniforms.time.value = elapsed;
      this.hotMaterial.uniforms.time.value = elapsed;
      this._cameraLocal.copy(this._inverse.copy(this.rocket.root.quaternion).invert()).multiply(camera.quaternion);
      for (let i = 0; i < this.diamonds.length; i++) {
        const d = this.diamonds[i]; d.position.y = -(i + 1) * length * .12;
        d.scale.set(radius * (.8 - i * .085), length / 18, 1); d.quaternion.copy(this._cameraLocal);
      }
      this.flameLight.intensity = throttle * (1 - vacuum) * 35;
    }
    this._q.fromArray(sim.quaternion); this._direction.set(0, 1, 0).applyQuaternion(this._q);
    this._nozzle.set(0, sim.stage === 0 ? 0 : 31.2, 0).applyQuaternion(this._q);
    const px = sim.position[0] + this._nozzle.x, py = sim.position[1] + this._nozzle.y, pz = sim.position[2] + this._nozzle.z;
    const d = this._direction;
    if (throttle > .02 && sim.phase !== 'FAIL') {
      this.emitDebt += dt * throttle * lerp(67, 9, vacuum);
      while (this.emitDebt >= 1) {
        this.emitDebt--;
        const spread = 2 + expansion;
        this.spawn(px + (Math.random() - .5) * spread, py, pz + (Math.random() - .5) * spread,
          sim.velocity[0] * .65 - d.x * 50 + (Math.random() - .5) * 8,
          sim.velocity[1] * .65 - d.y * 50 + (Math.random() - .5) * 6,
          sim.velocity[2] * .65 - d.z * 50 + (Math.random() - .5) * 8,
          4 + Math.random() * 6, lerp(6, 1.3, vacuum), 0);
      }
      if (sim.altitude < 150) {
        this.groundDebt += dt * throttle * 68 * (1 - sim.altitude / 180);
        while (this.groundDebt >= 1) {
          this.groundDebt--; const a = Math.random() * Math.PI * 2, speed = 9 + Math.random() * 18;
          this.spawn(px + Math.cos(a) * 5, .5 + Math.random() * 2, pz + Math.sin(a) * 5, Math.cos(a) * speed, 1 + Math.random() * 3, Math.sin(a) * speed, 6 + Math.random() * 7, 6 + Math.random() * 3, 1);
        }
      }
    }
    if (sim.phase === 'READY') {
      this.ventDebt += dt * 4;
      while (this.ventDebt >= 1) { this.ventDebt--; this.spawn(-2.3, 38, -1, -1 + Math.random(), .7 + Math.random(), Math.random() - .5, 1.2, 3, 4); }
    }
    for (const debris of this.rocket.debris) {
      if (debris.mesh === this.rocket.firstStage && debris.age < 3 && Math.random() < dt * 12) this.spawn(debris.position.x, debris.position.y, debris.position.z, debris.velocity.x * .9, debris.velocity.y * .9, debris.velocity.z * .9, 3, 2, 0);
    }
    let active = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) { this.alphas[i] = 0; this.drawSizes[i] = 0; continue; }
      active++; this.life[i] -= dt;
      const k = i * 3, age = 1 - Math.max(0, this.life[i]) / this.lifetime[i], kind = this.kind[i];
      const drag = Math.exp(-dt * (kind === 2 ? .2 : .38));
      for (let j = 0; j < 3; j++) this.velocities[k + j] *= drag;
      this.velocities[k + 1] += dt * (kind === 2 ? -C.surfaceGravity : kind === 3 ? 1 : 2.1);
      for (let j = 0; j < 3; j++) this.positions[k + j] += this.velocities[k + j] * dt;
      if (this.positions[k + 1] < .4 && Math.hypot(this.positions[k], this.positions[k + 2]) < 500) { this.positions[k + 1] = .4; this.velocities[k + 1] = Math.abs(this.velocities[k + 1]) * .3; }
      this.drawPositions[k] = this.positions[k] - origin.x; this.drawPositions[k + 1] = this.positions[k + 1] - origin.y; this.drawPositions[k + 2] = this.positions[k + 2] - origin.z;
      const fadeIn = Math.min(1, age * 7), fadeOut = (1 - age) ** 1.3;
      this.alphas[i] = fadeIn * fadeOut * (kind === 4 ? .22 : kind === 2 ? 1 : .62);
      this.drawSizes[i] = this.sizes[i] * (kind === 2 ? 1 - age * .6 : 1 + age * 4);
      if (kind === 2 || kind === 3) {
        this.colors[k] = lerp(4, .25, age); this.colors[k + 1] = lerp(1.5, .2, age); this.colors[k + 2] = lerp(.2, .18, age);
      } else {
        this.colors[k] = lerp(.88, .39, age); this.colors[k + 1] = lerp(.91, .39, age); this.colors[k + 2] = lerp(.88, .34, age);
      }
    }
    this.activeCount = active;
    for (const attr of Object.values(this.particles.geometry.attributes)) attr.needsUpdate = true;
    this.particleMaterial.uniforms.pixelScale.value = window.innerHeight * camera.projectionMatrix.elements[5] * .5;
  }

  shake(sim, elapsed, out) {
    const q = sim.dynamicPressure;
    const strength = sim.effectiveThrottle * q / (q + 12_000) * .17 * (sim.density > 0 ? 1 : 0);
    out.set(Math.sin(elapsed * 19.4) * strength, Math.sin(elapsed * 24.2 + 2) * strength * .65, Math.sin(elapsed * 17.7) * strength * .7);
    return out;
  }

  reset() { this.life.fill(0); this.alphas.fill(0); this.cursor = 0; this.emitDebt = this.groundDebt = this.ventDebt = 0; this.flame.visible = false; }
}
