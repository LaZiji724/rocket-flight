import * as THREE from 'three';
import { CONFIG as C } from './config.js';

export class Rocket {
  constructor(scene) {
    this.root = new THREE.Group();
    this.firstStage = new THREE.Group();
    this.upperStage = new THREE.Group();
    this.root.add(this.firstStage, this.upperStage);
    scene.add(this.root);
    this.scene = scene;
    this.debris = [];
    this._axis = new THREE.Vector3();
    this._offset = new THREE.Vector3();
    this._quaternion = new THREE.Quaternion();
    this.materials = {
      white: new THREE.MeshStandardMaterial({ color: 0xe7e8df, metalness: 0.6, roughness: 0.35 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x263339, metalness: 0.6, roughness: 0.35 }),
      black: new THREE.MeshStandardMaterial({ color: 0x172326, metalness: 0.6, roughness: 0.35 }),
      metal: new THREE.MeshStandardMaterial({ color: 0x758486, metalness: 0.82, roughness: 0.3 }),
      seam: new THREE.MeshStandardMaterial({ color: 0xb1bcb7, metalness: 0.7, roughness: 0.4 }),
    };
    for (const material of Object.values(this.materials)) material.envMapIntensity = .32;
    this.build();
  }

  mesh(geometry, material, parent, y = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y; mesh.castShadow = true; mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  build() {
    const m = this.materials;
    // 箭体以一级喷管出口为锚点；二级保留原有局部坐标，分离时质心无跳变。
    this.mesh(new THREE.CylinderGeometry(1.85, 1.85, 27.5, 48), m.white, this.firstStage, 16.25);
    this.mesh(new THREE.CylinderGeometry(1.85, 1.85, 3.1, 48), m.black, this.firstStage, 31.55);
    this.mesh(new THREE.CylinderGeometry(1.85, 1.85, 1.8, 48), m.dark, this.firstStage, 3.2);
    this.mesh(new THREE.CylinderGeometry(1.85, 1.85, 8.1, 48), m.dark, this.upperStage, 37.05);
    this.mesh(new THREE.CylinderGeometry(1.85, 1.85, 4.5, 48), m.white, this.upperStage, 43.35);
    const fairingPoints = [new THREE.Vector2(1.85, 0), new THREE.Vector2(1.85, .7), new THREE.Vector2(1.75, 1.6), new THREE.Vector2(1.35, 2.8), new THREE.Vector2(.85, 4.2), new THREE.Vector2(.25, 5.7), new THREE.Vector2(0, 6.4)];
    this.mesh(new THREE.LatheGeometry(fairingPoints, 48), m.white, this.upperStage, 45.6);
    const ringGeometry = new THREE.TorusGeometry(1.855, .025, 5, 48);
    for (const y of [4.1, 7, 13.5, 20, 26.5, 30, 33, 35.4, 40.8, 41.1, 45.6]) {
      const ring = this.mesh(ringGeometry, m.seam, y <= 33 ? this.firstStage : this.upperStage, y);
      ring.rotation.x = Math.PI / 2;
    }
    const wireGeo = new THREE.BoxGeometry(.12, 25, .12);
    for (let i = 0; i < 4; i++) {
      const angle = i * Math.PI / 2;
      const conduit = this.mesh(wireGeo, m.seam, this.firstStage, 17);
      conduit.position.x = Math.cos(angle) * 1.84; conduit.position.z = Math.sin(angle) * 1.84;
    }
    const fin = new THREE.Shape();
    fin.moveTo(0, 0); fin.lineTo(2.4, -.7); fin.lineTo(2.2, 1.2); fin.lineTo(0, 5.5); fin.closePath();
    const finGeo = new THREE.ExtrudeGeometry(fin, { depth: .11, bevelEnabled: false });
    for (let i = 0; i < 4; i++) {
      const pivot = new THREE.Group();
      pivot.rotation.y = Math.PI / 4 + i * Math.PI / 2;
      const f = this.mesh(finGeo, m.dark, pivot, 3.6); f.position.x = 1.7;
      this.firstStage.add(pivot);
    }
    const bellPoints = [new THREE.Vector2(.44, 1.95), new THREE.Vector2(.32, 1.7), new THREE.Vector2(.36, 1.25), new THREE.Vector2(.52, .65), new THREE.Vector2(.7, .15), new THREE.Vector2(.78, 0)];
    const bellGeo = new THREE.LatheGeometry(bellPoints, 28);
    for (let i = 0; i < 9; i++) {
      const bell = this.mesh(bellGeo, m.metal, this.firstStage, .25);
      if (i > 0) { const a = (i - 1) * Math.PI / 4; bell.position.x = Math.cos(a) * 1.15; bell.position.z = Math.sin(a) * 1.15; }
    }
    const upperBell = this.mesh(bellGeo, m.metal, this.upperStage, 31.2); upperBell.scale.set(1.8, 1.1, 1.8);
    const decal = this.makeDecal();
    const decalMat = new THREE.MeshStandardMaterial({ map: decal, transparent: true, roughness: .48, metalness: .2, envMapIntensity: .25, polygonOffset: true, polygonOffsetFactor: -1, depthWrite: false });
    const decalGeo = new THREE.PlaneGeometry(2.8, 13);
    for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      const label = this.mesh(decalGeo, decalMat, this.firstStage, 20.5);
      label.position.x = Math.sin(angle) * 1.88; label.position.z = Math.cos(angle) * 1.88; label.rotation.y = angle;
    }
    const grid = new THREE.CanvasTexture(this.makeChecker());
    grid.colorSpace = THREE.SRGBColorSpace;
    const gridMat = new THREE.MeshStandardMaterial({ map: grid, metalness: .6, roughness: .35, envMapIntensity: .32 });
    this.mesh(new THREE.CylinderGeometry(1.857, 1.857, 1.7, 48), gridMat, this.firstStage, 29.2);
    this.fragmentGeometries = [new THREE.CylinderGeometry(1.85, 1.85, 6.5, 20, 1, true, 0, Math.PI * .75), new THREE.BoxGeometry(1.6, 3.2, .5), new THREE.ConeGeometry(1.5, 4.4, 16)];
  }

  makeChecker() {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 64;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#e7e8df'; ctx.fillRect(0, 0, 512, 64);
    ctx.fillStyle = '#19282b'; for (let i = 0; i < 16; i++) ctx.fillRect(i * 32, i % 2 ? 0 : 32, 32, 32);
    return canvas;
  }

  makeDecal() {
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 1024;
    const ctx = canvas.getContext('2d'); ctx.textAlign = 'center'; ctx.fillStyle = '#19332e';
    ctx.font = '600 70px "PingFang SC", "Microsoft YaHei", sans-serif';
    for (const [i, ch] of [...'苍穹一号'].entries()) ctx.fillText(ch, 128, 180 + i * 115);
    ctx.fillStyle = '#315147'; ctx.fillRect(80, 680, 96, 3);
    ctx.font = '500 36px monospace'; ctx.fillText('CZ—01', 128, 755);
    ctx.beginPath(); ctx.arc(128, 875, 42, 0, Math.PI * 2); ctx.strokeStyle = '#315147'; ctx.lineWidth = 3; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(128, 840); ctx.lineTo(107, 895); ctx.lineTo(128, 883); ctx.lineTo(149, 895); ctx.closePath(); ctx.fill();
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
    return texture;
  }

  sync(sim, origin) {
    this.root.position.set(sim.position[0] - origin.x, sim.position[1] - origin.y, sim.position[2] - origin.z);
    this.root.quaternion.fromArray(sim.quaternion);
  }

  separate(sim) {
    const mesh = this.firstStage;
    this.root.remove(mesh); this.scene.add(mesh);
    this.addDebris(mesh, sim, 0, -3, 0);
  }

  addDebris(mesh, sim, offsetY = 0, relativeSpeed = -3, offsetX = 0) {
    const q = this._quaternion.fromArray(sim.quaternion);
    this._offset.set(offsetX, offsetY, 0).applyQuaternion(q);
    this._axis.set(0, relativeSpeed, 0).applyQuaternion(q);
    mesh.quaternion.copy(q);
    // 残骸仅在事件发生时分配，热循环复用已有对象。
    this.debris.push({ mesh, position: new THREE.Vector3(sim.position[0], sim.position[1], sim.position[2]).add(this._offset), velocity: new THREE.Vector3(sim.velocity[0], sim.velocity[1], sim.velocity[2]).add(this._axis), spin: new THREE.Vector3((Math.random() - .5) * .7, (Math.random() - .5) * .5, (Math.random() - .5) * .8), age: 0, ownedMaterial: false });
  }

  explode(sim) {
    this.root.visible = false;
    for (let i = 0; i < 8; i++) {
      const material = (i % 3 === 0 ? this.materials.dark : this.materials.white).clone();
      material.transparent = true;
      const mesh = new THREE.Mesh(this.fragmentGeometries[i % 3], material); mesh.castShadow = true;
      this.scene.add(mesh);
      this.addDebris(mesh, sim, 4 + i * 5.5, (Math.random() - .5) * 25, (Math.random() - .5) * 5);
      const d = this.debris[this.debris.length - 1]; d.ownedMaterial = true;
      d.velocity.x += (Math.random() - .5) * 25; d.velocity.z += (Math.random() - .5) * 25;
      d.spin.multiplyScalar(3);
    }
  }

  updateDebris(dt, origin) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]; d.age += dt;
      const r = Math.hypot(d.position.x, d.position.y + C.planetRadius, d.position.z);
      const k = -C.mu / (r * r * r);
      d.velocity.x += d.position.x * k * dt;
      d.velocity.y += (d.position.y + C.planetRadius) * k * dt;
      d.velocity.z += d.position.z * k * dt;
      d.position.addScaledVector(d.velocity, dt);
      d.mesh.position.copy(d.position).sub(origin);
      d.mesh.rotateX(d.spin.x * dt); d.mesh.rotateY(d.spin.y * dt); d.mesh.rotateZ(d.spin.z * dt);
      if (d.age > 6 && !d.ownedMaterial) {
        const copies = new Map();
        d.mesh.traverse((o) => { if (o.isMesh) { if (!copies.has(o.material)) { const m = o.material.clone(); m.transparent = true; copies.set(o.material, m); } o.userData.originalMaterial = o.material; o.material = copies.get(o.material); } });
        d.fadeMaterials = [...copies.values()]; d.ownedMaterial = true;
      }
      const opacity = Math.max(0, (C.debrisLifetime - d.age) / 2);
      if (d.fadeMaterials) for (const m of d.fadeMaterials) m.opacity = Math.min(1, opacity);
      else if (d.ownedMaterial) d.mesh.material.opacity = Math.min(1, opacity);
      if (d.age >= C.debrisLifetime) this.removeDebris(i);
    }
  }

  removeDebris(index) {
    const d = this.debris[index]; this.scene.remove(d.mesh);
    if (d.fadeMaterials) { d.mesh.traverse((o) => { if (o.userData.originalMaterial) { o.material = o.userData.originalMaterial; delete o.userData.originalMaterial; } }); for (const m of d.fadeMaterials) m.dispose(); }
    else if (d.ownedMaterial) d.mesh.material.dispose();
    this.debris.splice(index, 1);
  }

  reset() {
    for (let i = this.debris.length - 1; i >= 0; i--) this.removeDebris(i);
    this.firstStage.position.set(0, 0, 0); this.firstStage.quaternion.identity(); this.firstStage.visible = true;
    this.root.add(this.firstStage); this.root.visible = true;
    this.root.position.set(0, C.padHeight, 0); this.root.quaternion.identity();
  }
}
