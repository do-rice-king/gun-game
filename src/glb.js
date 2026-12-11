/* 轻量 GLB 解析器：只支持本项目需要的 glTF 2.0 子集（静态网格 + PBR 贴图 + 节点层级）。
 * 不依赖 GLTFLoader / ESM / fetch，因此 file:// 双击打开也能加载内嵌模型。 */
(function () {
  'use strict';
  const FPS = (window.FPS = window.FPS || {});
  const GL = (FPS.GLB = {});

  const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

  /** base64 → ArrayBuffer */
  GL.decode = function (b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  };

  /** 把二进制片段编成 data URI（贴图内嵌于 GLB） */
  function dataURI(bytes, mime) {
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return 'data:' + (mime || 'image/jpeg') + ';base64,' + btoa(s);
  }

  /**
   * 解析 GLB。
   * 返回 { scene, nodes, muzzle, mag, bolt }
   */
  GL.parse = function (buffer) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);
    if (view.getUint32(0, true) !== 0x46546c67) throw new Error('不是 GLB 文件');
    let off = 12;
    let json = null;
    let bin = null;
    while (off + 8 <= bytes.length) {
      const len = view.getUint32(off, true);
      const type = view.getUint32(off + 4, true);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(bytes.subarray(off + 8, off + 8 + len)));
      else if (type === 0x004e4942) bin = bytes.subarray(off + 8, off + 8 + len);
      off += 8 + len;
    }
    if (!json || !bin) throw new Error('GLB 缺少 JSON/BIN 块');

    /* ---- 访问器 ---- */
    function accessor(index) {
      const acc = json.accessors[index];
      const bv = json.bufferViews[acc.bufferView];
      const Type = COMP[acc.componentType];
      const n = NUM[acc.type] || 1;
      const start = (bv.byteOffset || 0) + (acc.byteOffset || 0);
      if (!bv.byteStride) {
        let arr = new Type(bin.buffer, bin.byteOffset + start, acc.count * n);
        if (acc.normalized && Type !== Float32Array) arr = normalizeArray(arr, acc.componentType);
        return arr;
      }
      const out = new (acc.componentType === 5126 ? Float32Array : Type)(acc.count * n);
      const stride = bv.byteStride;
      const dv = new DataView(bin.buffer, bin.byteOffset);
      for (let i = 0; i < acc.count; i++) {
        for (let c = 0; c < n; c++) {
          const p = start + i * stride + c * SIZE[acc.componentType];
          out[i * n + c] = readComp(dv, p, acc.componentType, !!acc.normalized);
        }
      }
      return out;
    }
    function readComp(dv, p, t, norm) {
      switch (t) {
        case 5120: return norm ? Math.max(dv.getInt8(p) / 127, -1) : dv.getInt8(p);
        case 5121: return norm ? dv.getUint8(p) / 255 : dv.getUint8(p);
        case 5122: return norm ? Math.max(dv.getInt16(p, true) / 32767, -1) : dv.getInt16(p, true);
        case 5123: return norm ? dv.getUint16(p, true) / 65535 : dv.getUint16(p, true);
        case 5125: return dv.getUint32(p, true);
        default: return dv.getFloat32(p, true);
      }
    }
    function normalizeArray(arr, t) {
      const out = new Float32Array(arr.length);
      const div = t === 5121 ? 255 : t === 5123 ? 65535 : t === 5120 ? 127 : 32767;
      for (let i = 0; i < arr.length; i++) out[i] = Math.max(arr[i] / div, t === 5121 || t === 5123 ? 0 : -1);
      return out;
    }
    function floatArray(a) {
      return a instanceof Float32Array ? a : new Float32Array(a);
    }

    /* ---- 贴图 ---- */
    const texCache = {};
    function texture(index, srgb) {
      const key = index + '|' + (srgb ? 's' : 'l');
      if (texCache[key]) return texCache[key];
      const td = json.textures[index];
      const img = json.images[td.source];
      const bv = json.bufferViews[img.bufferView];
      const slice = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
      const tex = new THREE.TextureLoader().load(dataURI(slice, img.mimeType || 'image/jpeg'));
      tex.flipY = false;
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = 4;
      texCache[key] = tex;
      return tex;
    }

    /* ---- 材质 ---- */
    const mats = (json.materials || []).map((m) => {
      const p = m.pbrMetallicRoughness || {};
      const mat = new THREE.MeshStandardMaterial({
        color: p.baseColorFactor ? new THREE.Color().setRGB(p.baseColorFactor[0], p.baseColorFactor[1], p.baseColorFactor[2]) : 0xffffff,
        metalness: p.metallicFactor == null ? 1 : p.metallicFactor,
        roughness: p.roughnessFactor == null ? 1 : p.roughnessFactor,
        side: m.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      });
      mat.name = m.name || '';
      if (p.baseColorTexture) mat.map = texture(p.baseColorTexture.index, true);
      if (p.metallicRoughnessTexture) {
        const t = texture(p.metallicRoughnessTexture.index, false);
        mat.metalnessMap = t;
        mat.roughnessMap = t;
      }
      if (m.normalTexture) {
        mat.normalMap = texture(m.normalTexture.index, false);
        const s = m.normalTexture.scale == null ? 1 : m.normalTexture.scale;
        mat.normalScale.set(s, s);
      }
      if (m.emissiveFactor) mat.emissive = new THREE.Color().setRGB(m.emissiveFactor[0], m.emissiveFactor[1], m.emissiveFactor[2]);
      return mat;
    });

    /* ---- 网格与节点 ---- */
    function geometry(prim) {
      const g = new THREE.BufferGeometry();
      for (const key in prim.attributes) {
        const name = key === 'POSITION' ? 'position' : key === 'NORMAL' ? 'normal' : key === 'TEXCOORD_0' ? 'uv' : key === 'COLOR_0' ? 'color' : null;
        if (!name) continue;
        g.setAttribute(name, new THREE.BufferAttribute(floatArray(accessor(prim.attributes[key])), name === 'color' && NUM[json.accessors[prim.attributes[key]].type] === 4 ? 4 : NUM[json.accessors[prim.attributes[key]].type]));
      }
      if (prim.indices != null) g.setIndex(new THREE.BufferAttribute(accessor(prim.indices), 1));
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      return g;
    }
    function meshObject(mi, name) {
      const def = json.meshes[mi];
      if (def.primitives.length === 1) {
        const p = def.primitives[0];
        const mesh = new THREE.Mesh(geometry(p), p.material == null ? mats[0] : mats[p.material]);
        mesh.name = name || def.name || '';
        return mesh;
      }
      const group = new THREE.Group();
      group.name = name || def.name || '';
      def.primitives.forEach((p, i) => {
        const mesh = new THREE.Mesh(geometry(p), p.material == null ? mats[0] : mats[p.material]);
        mesh.name = (name || def.name || 'part') + '_' + i;
        group.add(mesh);
      });
      return group;
    }
    const nodes = json.nodes.map((n, i) => {
      const o = n.mesh != null ? meshObject(n.mesh, n.name) : new THREE.Group();
      if (n.name) o.name = n.name;
      else o.name = 'node' + i;
      if (n.matrix) {
        o.matrix.fromArray(n.matrix);
        o.matrixAutoUpdate = false;
      } else {
        if (n.translation) o.position.fromArray(n.translation);
        if (n.rotation) o.quaternion.fromArray(n.rotation);
        if (n.scale) o.scale.fromArray(n.scale);
      }
      return o;
    });
    json.nodes.forEach((n, i) => (n.children || []).forEach((ci) => nodes[i].add(nodes[ci])));
    const scene = new THREE.Group();
    const roots = json.scenes[(json.scene || 0)].nodes || [];
    roots.forEach((i) => scene.add(nodes[i]));
    scene.updateMatrixWorld(true);

    /* ---- 枪口 / 可动件 ---- */
    const box = new THREE.Box3().setFromObject(scene);
    let minZ = Infinity;
    let sx = 0, sy = 0, n = 0;
    const v = new THREE.Vector3();
    scene.traverse((o) => {
      if (!o.isMesh) return;
      const pos = o.geometry.getAttribute('position');
      if (!pos) return;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
        if (v.z < minZ - 0.004) { minZ = v.z; sx = 0; sy = 0; n = 0; }
        if (Math.abs(v.z - minZ) < 0.004) { sx += v.x; sy += v.y; n++; }
      }
    });
    const muzzle = n
      ? new THREE.Vector3(sx / n, sy / n, minZ - 0.014)
      : new THREE.Vector3(0, (box.min.y + box.max.y) / 2, box.min.z - 0.02);
    const find = (re) => {
      let found = null;
      scene.traverse((o) => { if (!found && re.test(o.name)) found = o; });
      return found;
    };
    return {
      scene: scene,
      muzzle: muzzle,
      mag: find(/(^|_)mag(azine)?/i),
      bolt: find(/bolt/i),
      bounds: box,
    };
  };

  GL.dataURI = dataURI;
})();
