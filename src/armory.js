/* 军械库详情面板：独立 WebGL 预览，展示当前选中武器的真实模型。 */
(function () {
  'use strict';
  const FPS = (window.FPS = window.FPS || {});
  const A = (FPS.ArmoryPreview = {});
  let renderer = null;
  let scene = null;
  let camera = null;
  let pivot = null;
  let canvas = null;
  let raf = 0;
  let active = false;
  let lastId = null;
  let spin = 0;

  A.init = function (el) {
    if (renderer) return;
    canvas = el;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, alpha: true, antialias: true });
    } catch (e) {
      console.warn('[ArmoryPreview] WebGL 不可用', e);
      renderer = null;
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x000000, 0);
    scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xbfd4ff, 3.2));
    const key = new THREE.DirectionalLight(0xfff2d6, 5.0);
    key.position.set(-1.2, 2.2, 2.4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 2.6);
    rim.position.set(1.5, 0.6, -2);
    scene.add(rim);
    camera = new THREE.PerspectiveCamera(30, 1, 0.01, 20);
    camera.position.set(0.95, 0.28, 1.35);
    camera.lookAt(0, 0, 0);
    pivot = new THREE.Group();
    scene.add(pivot);
    spin = 0;
  };

  A.show = function (id) {
    lastId = id;
    if (!renderer || !id) return;
    while (pivot.children.length) pivot.remove(pivot.children[0]);
    try {
      const built = FPS.Gfx.buildGun(id, 1);
      const gun = built.group;
      gun.rotation.y = Math.PI; // 枪模枪口朝 -Z，转过来向观众展示侧面
      const box = new THREE.Box3().setFromObject(gun);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const s = 1.5 / Math.max(size.x, size.y, size.z, 0.001);
      gun.scale.setScalar(s);
      gun.position.set(-center.x * s, -center.y * s, -center.z * s);
      pivot.add(gun);
      spin = 0.6;
    } catch (e) {
      console.warn('[ArmoryPreview] 无法展示 ' + id, e);
    }
  };

  function frame() {
    raf = requestAnimationFrame(frame);
    if (!active || !renderer) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w > 0 && h > 0) {
      if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
      if (pivot.children.length) {
        spin += 0.006;
        pivot.rotation.y = Math.sin(spin) * 0.55 - 0.25;
        pivot.rotation.x = Math.sin(spin * 0.7) * 0.06;
      }
      renderer.render(scene, camera);
    }
  }

  A.setActive = function (on) {
    active = !!on;
    if (active && !raf) frame();
  };

  A.current = function () {
    return lastId;
  };
})();
