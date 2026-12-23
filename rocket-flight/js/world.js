import * as THREE from 'three';
import { CONFIG as C, clamp, smoothstep, lerp } from './config.js';

// 可复现的程序噪声：没有外部图片请求，每次重置保留同一个世界。
function hash(x, y) { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); }
function noise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash(ix, iy), hash(ix + 1, iy), u), lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), u), v);
}

function hash3(x, y, z) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function noise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let u = x - ix, v = y - iy, w = z - iz;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  return lerp(lerp(lerp(hash3(ix, iy, iz), hash3(ix + 1, iy, iz), u), lerp(hash3(ix, iy + 1, iz), hash3(ix + 1, iy + 1, iz), u), v), lerp(lerp(hash3(ix, iy, iz + 1), hash3(ix + 1, iy, iz + 1), u), lerp(hash3(ix, iy + 1, iz + 1), hash3(ix + 1, iy + 1, iz + 1), u), v), w);
}

export function softTexture(color = '255,255,255') {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const ctx = c.getContext('2d'); const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, `rgba(${color},1)`); gradient.addColorStop(.2, `rgba(${color},.65)`); gradient.addColorStop(.55, `rgba(${color},.15)`); gradient.addColorStop(1, `rgba(${color},0)`);
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export class World {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer;
    this.center = new THREE.Vector3(0, -C.planetRadius, 0);
    this.launchSite = new THREE.Group(); scene.add(this.launchSite);
    this.swingArms = [];
    this.materials = {
      concrete: new THREE.MeshStandardMaterial({ color: 0x7c8882, roughness: .94 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x305465, metalness: .7, roughness: .42 }),
      steelDark: new THREE.MeshStandardMaterial({ color: 0x213c48, metalness: .7, roughness: .45 }),
      white: new THREE.MeshStandardMaterial({ color: 0xb5c2bb, metalness: .35, roughness: .7 }),
      yellow: new THREE.MeshStandardMaterial({ color: 0xc5a867, metalness: .35, roughness: .7 }),
      road: new THREE.MeshStandardMaterial({ color: 0x354341, roughness: .98 }),
      window: new THREE.MeshStandardMaterial({ color: 0x538286, metalness: .7, roughness: .25 }),
    };
    for (const material of Object.values(this.materials)) material.envMapIntensity = .18;
    this.unitBox = new THREE.BoxGeometry(1, 1, 1);
    this.unitCylinder = new THREE.CylinderGeometry(1, 1, 1, 24);
    this._direction = new THREE.Vector3(); this._mid = new THREE.Vector3(); this._up = new THREE.Vector3(0, 1, 0);
    this.makeSky(); this.makePlanet(); this.makeGround(); this.makeLaunchSite(); this.makeLights();
    this._sunDirection = new THREE.Vector3(-.55, .45, -.65).normalize();
  }

  makeSky() {
    this.skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { altitude: { value: 0 } },
      vertexShader: 'varying vec3 vDirection; void main(){vDirection=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: `uniform float altitude; varying vec3 vDirection;
        void main(){vec3 dir=normalize(vDirection);float up=pow(max(dir.y,0.0),0.55);
        vec3 low=mix(vec3(0.38,0.61,0.72),vec3(0.065,0.22,0.38),up);
        vec3 high=mix(vec3(0.075,0.13,0.24),vec3(0.015,0.026,0.075),up);
        vec3 color=mix(low,high,smoothstep(3000.0,45000.0,altitude));
        color=mix(color,vec3(0.0015,0.003,0.008),smoothstep(35000.0,85000.0,altitude));
        float haze=exp(-abs(dir.y)*15.0)*(1.0-smoothstep(10000.0,60000.0,altitude));
        color+=vec3(0.11,0.10,0.07)*haze;gl_FragColor=vec4(color,1.0);}`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(4_000_000, 24, 16), this.skyMaterial);
    this.sky.renderOrder = -10; this.sky.frustumCulled = false; this.scene.add(this.sky);
    const starPositions = new Float32Array(C.starCount * 3), starColors = new Float32Array(C.starCount * 3);
    for (let i = 0; i < C.starCount; i++) {
      const a = hash(i, 8) * Math.PI * 2, y = hash(i, 19) * 2 - 1, r = Math.sqrt(1 - y * y) * 2_000_000;
      starPositions[i * 3] = r * Math.cos(a); starPositions[i * 3 + 1] = y * 2_000_000; starPositions[i * 3 + 2] = r * Math.sin(a);
      const b = .55 + hash(i, 32) * .45;
      starColors[i * 3] = b; starColors[i * 3 + 1] = b * (.85 + hash(i, 42) * .15); starColors[i * 3 + 2] = b * (.8 + hash(i, 43) * .2);
    }
    const starGeo = new THREE.BufferGeometry(); starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3)); starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
    this.starMaterial = new THREE.PointsMaterial({ size: 1.4, sizeAttenuation: false, map: softTexture(), transparent: true, opacity: 0, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.stars = new THREE.Points(starGeo, this.starMaterial); this.stars.frustumCulled = false; this.stars.renderOrder = -9; this.scene.add(this.stars);
    const sunMat = new THREE.SpriteMaterial({ map: softTexture('255,234,194'), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: .6, color: 0xffe9cd });
    this.sunSprite = new THREE.Sprite(sunMat); this.sunSprite.scale.setScalar(270_000); this.sunSprite.renderOrder = -8; this.scene.add(this.sunSprite);
    this.sunDisk = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, color: 0xfff4dd, opacity: 1 }));
    this.sunDisk.scale.setScalar(23_000); this.scene.add(this.sunDisk);
  }

  makePlanet() {
    const width = 2048, height = 1024;
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d'); const image = ctx.createImageData(width, height);
    // 在球面三维坐标中采样分形噪声，跨经度接缝连续，避免极区拉丝。
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const lon = x / width * Math.PI * 2, lat = (y / height - .5) * Math.PI;
      const sx = Math.cos(lat) * Math.cos(lon), sy = Math.sin(lat), sz = Math.cos(lat) * Math.sin(lon);
      const n = noise3(sx * 2.8 + 10, sy * 2.8 + 21, sz * 2.8 + 31) * .51
        + noise3(sx * 5.8 + 10, sy * 5.8 + 21, sz * 5.8 + 31) * .27
        + noise3(sx * 12.5 + 10, sy * 12.5 + 21, sz * 12.5 + 31) * .14
        + noise3(sx * 29 + 10, sy * 29 + 21, sz * 29 + 31) * .08;
      const detail = noise3(sx * 95 + 3, sy * 95 + 7, sz * 95 + 11);
      const land = smoothstep(.505, .525, n);
      const dry = smoothstep(.56, .72, n) * .65 + (1 - smoothstep(.23, .55, Math.abs(lat))) * .16;
      const shallow = smoothstep(.45, .515, n);
      let red = lerp(lerp(5, 18, shallow), lerp(30, 128, dry) + detail * 9, land);
      let green = lerp(lerp(27, 73, shallow), lerp(72, 116, dry) + detail * 10, land);
      let blue = lerp(lerp(48, 91, shallow), lerp(47, 70, dry) + detail * 5, land);
      const polar = smoothstep(1.20, 1.46, Math.abs(lat) + (detail - .5) * .07);
      const cloudNoise = noise3(sx * 10 + sy * 3 + 40, sy * 13 + 50, sz * 10 + 60) * .7
        + noise3(sx * 26 + 40, sy * 30 + 50, sz * 26 + 60) * .3;
      const cloud = smoothstep(.57, .76, cloudNoise) * .62;
      const i = (y * width + x) * 4;
      image.data[i] = lerp(lerp(red, 210, polar), 225, cloud);
      image.data[i + 1] = lerp(lerp(green, 225, polar), 234, cloud);
      image.data[i + 2] = lerp(lerp(blue, 228, polar), 238, cloud);
      image.data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
    this.planet = new THREE.Mesh(new THREE.SphereGeometry(C.planetRadius, 128, 96), new THREE.MeshStandardMaterial({ map: texture, roughness: .95, metalness: 0, envMapIntensity: .12 }));
    this.scene.add(this.planet);
    this.atmosphereMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      uniforms: { glowColor: { value: new THREE.Color(0x429de2) }, strength: { value: .52 } },
      vertexShader: `#include <common>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vNormal; varying vec3 vPosition; void main(){vNormal=normalize(normalMatrix*normal);vec4 p=modelViewMatrix*vec4(position,1.0);vPosition=p.xyz;gl_Position=projectionMatrix*p;
        #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <logdepthbuf_pars_fragment>
        uniform vec3 glowColor;uniform float strength;varying vec3 vNormal;varying vec3 vPosition;void main(){
        #include <logdepthbuf_fragment>
        float rim=pow(1.0-abs(dot(normalize(vNormal),normalize(-vPosition))),3.5);gl_FragColor=vec4(glowColor*rim*strength,rim*strength);}`,
    });
    this.atmosphere = new THREE.Mesh(new THREE.SphereGeometry(C.planetRadius * 1.025, 96, 64), this.atmosphereMaterial); this.scene.add(this.atmosphere);
    this.orbitVertices = new Float32Array(257 * 3);
    const orbitGeometry = new THREE.BufferGeometry(); orbitGeometry.setAttribute('position', new THREE.BufferAttribute(this.orbitVertices, 3).setUsage(THREE.DynamicDrawUsage));
    this.orbitLine = new THREE.Line(orbitGeometry, new THREE.LineBasicMaterial({ color: 0x7cffb2, transparent: true, opacity: .53 }));
    this.orbitLine.frustumCulled = false; this.orbitLine.visible = false; this.scene.add(this.orbitLine);
    this.shipMarker = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.sunSprite.material.map, color: 0x7cffb2, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.shipMarker.visible = false; this.shipMarker.scale.setScalar(8_000); this.scene.add(this.shipMarker);
    this.orbitVisible = false; this.orbitUpdateClock = 1;
  }

  makeGround() {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1024;
    const ctx = canvas.getContext('2d'); const data = ctx.createImageData(1024, 1024);
    for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) {
      const n = noise(x / 90, y / 90) * .65 + noise(x / 12, y / 12) * .35;
      const rad = Math.hypot((x - 512) / 512, (y - 512) / 512);
      const alpha = (1 - smoothstep(.65 + n * .18, 1, rad)) * 255;
      const i = (y * 1024 + x) * 4; data.data[i] = 73 + n * 22; data.data[i + 1] = 88 + n * 24; data.data[i + 2] = 76 + n * 18; data.data[i + 3] = alpha;
    }
    ctx.putImageData(data, 0, 0);
    ctx.strokeStyle = '#4a5752'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(512, 512); ctx.lineTo(512, 800); ctx.bezierCurveTo(512, 850, 420, 850, 360, 900); ctx.stroke();
    ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(180, 700); ctx.lineTo(850, 700); ctx.stroke();
    ctx.strokeStyle = '#b1b39a66'; ctx.lineWidth = .5; ctx.setLineDash([4, 5]); ctx.beginPath(); ctx.moveTo(512, 520); ctx.lineTo(512, 800); ctx.stroke(); ctx.setLineDash([]);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
    const geo = new THREE.PlaneGeometry(12_000, 12_000, 64, 64); geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, -1 - (p.getX(i) ** 2 + p.getZ(i) ** 2) / (2 * C.planetRadius));
    geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: texture, roughness: 1, transparent: true, alphaTest: .05 }));
    ground.receiveShadow = true; this.launchSite.add(ground);
    const apronTexture = this.makeApronTexture();
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(145, 145), new THREE.MeshStandardMaterial({ map: apronTexture, roughness: .9 }));
    apron.rotation.x = -Math.PI / 2; apron.position.y = .03; apron.receiveShadow = true; this.launchSite.add(apron);
    const road = new THREE.Mesh(new THREE.BoxGeometry(12, .15, 600), this.materials.road); road.position.set(45, .08, 320); road.receiveShadow = true; this.launchSite.add(road);
    const stripeGeo = new THREE.BoxGeometry(.22, .04, 6);
    for (let i = 0; i < 35; i++) { const stripe = new THREE.Mesh(stripeGeo, this.materials.white); stripe.position.set(45, .19, 50 + i * 16); this.launchSite.add(stripe); }
    for (let i = 0; i < 11; i++) {
      const x = i < 6 ? -190 - (i % 3) * 70 : 150 + (i % 3) * 85;
      const z = -160 - Math.floor(i / 3) * 120;
      this.box(30 + (i % 3) * 12, 6 + i % 4 * 3, 30, x, 3 + i % 4 * 1.5, z, this.materials.white);
      this.box(32 + (i % 3) * 12, .5, 32, x, 6.3 + i % 4 * 3, z, this.materials.steelDark);
      this.box(20, 2, .1, x, 4 + i % 4 * 2, z + 15.1, this.materials.window);
    }
    for (let i = 0; i < 3; i++) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(14, 14.5, 1, 32), this.materials.concrete); base.position.set(-100 - i * 35, .5, -85); base.receiveShadow = true; this.launchSite.add(base);
      const tank = new THREE.Mesh(new THREE.SphereGeometry(12, 24, 16), this.materials.white); tank.position.set(-100 - i * 35, 12.8, -85); tank.castShadow = true; this.launchSite.add(tank);
    }
  }

  makeApronTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 1024;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#818d86'; ctx.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 6000; i++) { const x = hash(i, 3) * 1024, y = hash(i, 7) * 1024; ctx.fillStyle = i % 2 ? '#687b7025' : '#d2d4b61a'; ctx.fillRect(x, y, 3, 3); }
    ctx.strokeStyle = '#4b5d5133'; ctx.lineWidth = 1;
    for (let i = 0; i < 1024; i += 64) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke(); }
    ctx.strokeStyle = '#c7b373'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(512, 512, 222, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#d4d6b9'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(512, 512, 265, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#c7b373'; ctx.font = '500 62px monospace'; ctx.textAlign = 'center'; ctx.fillText('01', 512, 870);
    ctx.strokeStyle = '#bdb787'; ctx.lineWidth = 2; ctx.setLineDash([8, 8]); ctx.strokeRect(74, 74, 876, 876);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }

  box(w, h, d, x, y, z, material, parent = this.launchSite) {
    const mesh = new THREE.Mesh(this.unitBox, material); mesh.scale.set(w, h, d); mesh.position.set(x, y, z);
    mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
  }

  beam(ax, ay, az, bx, by, bz, width = .3, material = this.materials.steel, parent = this.launchSite) {
    this._direction.set(bx - ax, by - ay, bz - az);
    const beam = new THREE.Mesh(this.unitBox, material); beam.scale.set(width, this._direction.length(), width);
    beam.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    beam.quaternion.setFromUnitVectors(this._up, this._direction.normalize()); beam.castShadow = true; parent.add(beam); return beam;
  }

  makeLaunchSite() {
    const m = this.materials;
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(15, 17, 3, 64), m.concrete); pad.position.y = 1.5; pad.receiveShadow = true; pad.castShadow = true; this.launchSite.add(pad);
    const table = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 8.5, .8, 48), m.steelDark); table.position.y = 5.5; table.receiveShadow = true; this.launchSite.add(table);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; this.box(1, 3, 1, Math.cos(a) * 5, 4, Math.sin(a) * 5, m.steel); }
    this.box(4.5, 1.6, 34, 0, 1.5, 25, m.steelDark);
    this.box(14, .8, 10, -13, .8, -1, m.concrete);
    // 蓝色勤务塔使用共享 BoxGeometry 组成，包含实体横梁与交叉斜撑。
    const tx = -12, tz = -3, hw = 2.8;
    for (const x of [-hw, hw]) for (const z of [-hw, hw]) this.box(.55, 62, .55, tx + x, 31, tz + z, m.steel);
    for (let y = 3; y <= 60; y += 7.3) {
      this.box(6.8, .4, 6.8, tx, y, tz, m.steelDark);
      for (const z of [-hw, hw]) { this.beam(tx - hw, y, tz + z, tx + hw, y + 7.3, tz + z, .22); this.beam(tx + hw, y, tz + z, tx - hw, y + 7.3, tz + z, .22); }
      for (const x of [-hw, hw]) this.beam(tx + x, y, tz - hw, tx + x, y + 7.3, tz + hw, .22);
      for (const z of [-3.3, 3.3]) this.box(6.8, .06, .07, tx, y + 1, tz + z, m.yellow);
    }
    this.box(.5, 65, .6, tx, 32.5, tz + 3.1, m.white);
    this.box(7.6, 1.1, 7.6, tx, 62, tz, m.steel);
    for (const y of [17, 34, 46]) {
      const pivot = new THREE.Group(); pivot.position.set(tx + hw, y, tz); this.launchSite.add(pivot);
      this.box(8.9, .55, 1.15, 4.45, 0, 0, m.steel, pivot);
      this.beam(0, 0, 0, 8.7, 2.6, 0, .19, m.steel, pivot);
      this.box(.7, 2.2, 1.7, 8.5, -.5, 0, m.white, pivot);
      this.swingArms.push(pivot);
    }
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4, x = Math.cos(a) * 48, z = Math.sin(a) * 48;
      this.box(1, 3.5, 1, x, 1.75, z, m.concrete);
      const pole = new THREE.Mesh(this.unitCylinder, m.white); pole.scale.set(.21, 66, .21); pole.position.set(x, 35, z); pole.castShadow = true; this.launchSite.add(pole);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(.16, 5, 8), m.metal || m.steel); tip.position.set(x, 70, z); this.launchSite.add(tip);
      const light = new THREE.Mesh(new THREE.SphereGeometry(.3, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff5e3b })); light.position.set(x, 67, z); this.launchSite.add(light);
      if (i > 0) this.beam(x, 66, z, Math.cos(a - Math.PI / 2) * 48, 66, Math.sin(a - Math.PI / 2) * 48, .035, m.steelDark);
    }
    const path = new THREE.Mesh(new THREE.TorusGeometry(14.3, .12, 6, 80), m.yellow); path.rotation.x = Math.PI / 2; path.position.y = 3.05; this.launchSite.add(path);
    for (let i = 0; i < 10; i++) this.box(3, .2, .8, 21, .2 + i * .32, 9 - i * .6, m.concrete);
  }

  makeLights() {
    this.hemi = new THREE.HemisphereLight(0xc4e2ee, 0x526548, 2.05); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffe6c6, 3.1); this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.camera.left = -100; this.sun.shadow.camera.right = 100;
    this.sun.shadow.camera.top = 110; this.sun.shadow.camera.bottom = -100; this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 700;
    this.sun.shadow.normalBias = .12; this.sun.shadow.bias = -.0001; this.scene.add(this.sun, this.sun.target);
    this.fill = new THREE.DirectionalLight(0xd3e6ed, 1.4); this.fill.position.set(100, 150, 100); this.scene.add(this.fill);
  }

  updateOrbit(sim, origin, dt) {
    const o = sim.orbit, visible = this.orbitVisible && sim.liftedOff && o.eccentricity < 1;
    this.orbitLine.visible = visible; this.shipMarker.visible = visible;
    if (!visible) return;
    this.shipMarker.position.set(sim.position[0] - origin.x, sim.position[1] - origin.y, sim.position[2] - origin.z);
    this.orbitUpdateClock += dt;
    // 轨道相对行星固定：每帧只平移浮动原点，每 0.2 s 重算一次轨道曲线。
    this.orbitLine.position.set(-origin.x, -C.planetRadius - origin.y, -origin.z);
    if (this.orbitUpdateClock < .2) return;
    this.orbitUpdateClock = 0;
    const e = o.eccentricity, el = Math.max(e, 1e-10), hl = Math.hypot(o.hx, o.hy, o.hz) || 1;
    let ex = o.ex / el, ey = o.ey / el, ez = o.ez / el;
    if (e < 1e-8) { ex = sim.radial[0]; ey = sim.radial[1]; ez = sim.radial[2]; }
    const nx = o.hx / hl, ny = o.hy / hl, nz = o.hz / hl;
    const tx = ny * ez - nz * ey, ty = nz * ex - nx * ez, tz = nx * ey - ny * ex;
    const semilatus = o.semiMajorAxis * (1 - e * e);
    for (let i = 0; i <= 256; i++) {
      const a = i / 256 * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), r = semilatus / (1 + e * c), k = i * 3;
      this.orbitVertices[k] = (ex * c + tx * sn) * r;
      this.orbitVertices[k + 1] = (ey * c + ty * sn) * r;
      this.orbitVertices[k + 2] = (ez * c + tz * sn) * r;
    }
    this.orbitLine.geometry.attributes.position.needsUpdate = true;
  }

  update(sim, origin, camera, dt) {
    const h = sim.altitude;
    this.updateOrbit(sim, origin, dt);
    this.launchSite.position.copy(origin).multiplyScalar(-1);
    this.launchSite.visible = h < 160_000;
    this.planet.position.copy(this.center).sub(origin); this.atmosphere.position.copy(this.planet.position);
    this.sky.position.copy(camera.position); this.stars.position.copy(camera.position);
    const cameraAltitude = Math.hypot(camera.position.x + origin.x, camera.position.y + origin.y + C.planetRadius, camera.position.z + origin.z) - C.planetRadius;
    this.skyMaterial.uniforms.altitude.value = cameraAltitude;
    this.starMaterial.opacity = smoothstep(20_000, 80_000, cameraAltitude) * .95;
    this.sunSprite.position.copy(camera.position).addScaledVector(this._sunDirection, 1_500_000);
    this.sunDisk.position.copy(this.sunSprite.position);
    this.hemi.intensity = lerp(2.05, .4, smoothstep(0, 80_000, h));
    this.fill.intensity = lerp(1.4, .4, smoothstep(0, 80_000, h));
    this.atmosphereMaterial.uniforms.strength.value = lerp(.04, 1.2, smoothstep(5_000, 90_000, h));
    this.sun.position.set(-180, 240, -200); this.sun.target.position.set(0, 15, 0);
    // 仅发射场附近计算动态阴影，进入太空后关闭以控制 GPU 预算。
    this.sun.castShadow = h < 1_500;
    const armAngle = sim.phase === 'READY' ? 0 : smoothstep(0, 2, sim.time) * -1.65;
    for (const arm of this.swingArms) arm.rotation.y = armAngle;
  }
}
