/* 轻量 GLB 解析器：支持静态网格 + PBR 贴图 + 节点层级，以及骨骼蒙皮与动画
 * （JOINTS_0 / WEIGHTS_0 / skins / animations → SkinnedMesh / Skeleton / AnimationClip）。
 * 不依赖 GLTFLoader / ESM / fetch，因此 file:// 双击打开也能加载内嵌模型。
 * 注意：vendor 的 UMD 构建不含 SkeletonUtils，克隆带骨骼的场景请用 GL.cloneSkinned()。 */
(function () {
  'use strict';
  const FPS = (window.FPS = window.FPS || {});
  const GL = (FPS.GLB = {});

  const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  // inverseBindMatrices 是 MAT4，必须按 16 个 float/元素读，否则骨骼逆绑定矩阵会丢失
  const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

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
    function texture(index, srgb, channel) {
      const ch = channel || 0;
      const key = index + '|' + (srgb ? 's' : 'l') + '|' + ch;
      if (texCache[key]) return texCache[key];
      const td = json.textures[index];
      const img = json.images[td.source];
      const bv = json.bufferViews[img.bufferView];
      const slice = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
      const tex = new THREE.TextureLoader().load(dataURI(slice, img.mimeType || 'image/jpeg'));
      tex.flipY = false;
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = 4;
      if (ch) tex.channel = ch;
      texCache[key] = tex;
      return tex;
    }
    const texCoordOf = (info) => (info && info.texCoord ? info.texCoord : 0);

    /* ---- 材质 ---- */
    const mats = (json.materials || []).map((m) => {
      const p = m.pbrMetallicRoughness || {};
      const alphaMode = m.alphaMode || 'OPAQUE';
      const mat = new THREE.MeshStandardMaterial({
        color: p.baseColorFactor ? new THREE.Color().setRGB(p.baseColorFactor[0], p.baseColorFactor[1], p.baseColorFactor[2]) : 0xffffff,
        metalness: p.metallicFactor == null ? 1 : p.metallicFactor,
        roughness: p.roughnessFactor == null ? 1 : p.roughnessFactor,
        side: m.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      });
      mat.name = m.name || '';
      if (p.baseColorTexture) mat.map = texture(p.baseColorTexture.index, true, texCoordOf(p.baseColorTexture));
      if (p.metallicRoughnessTexture) {
        const t = texture(p.metallicRoughnessTexture.index, false, texCoordOf(p.metallicRoughnessTexture));
        mat.metalnessMap = t;
        mat.roughnessMap = t;
      }
      if (m.normalTexture) {
        mat.normalMap = texture(m.normalTexture.index, false, texCoordOf(m.normalTexture));
        const s = m.normalTexture.scale == null ? 1 : m.normalTexture.scale;
        mat.normalScale.set(s, s);
      }
      // 环境光遮蔽：让缝隙、凹槽变暗，模拟原模型的体积感
      if (m.occlusionTexture) {
        mat.aoMap = texture(m.occlusionTexture.index, false, texCoordOf(m.occlusionTexture));
        mat.aoMapIntensity = m.occlusionTexture.strength == null ? 1 : m.occlusionTexture.strength;
      }
      // glTF 的 emissive 是 factor × 贴图；不少 Sketchfab 模型把 factor 写成 [1,1,1]
      // 并配一张近乎全黑的自发光遮罩。若只应用 factor、或贴图未就绪，整把枪会被烧成纯白。
      if (m.emissiveTexture) mat.emissiveMap = texture(m.emissiveTexture.index, true, texCoordOf(m.emissiveTexture));
      if (m.emissiveFactor) {
        const e = m.emissiveFactor;
        // 没有自发光贴图时，纯白 factor 等同于整物体白色自发光，直接用黑色兜底
        if (!m.emissiveTexture && e[0] > 0.99 && e[1] > 0.99 && e[2] > 0.99) mat.emissive.setRGB(0, 0, 0);
        else mat.emissive.setRGB(e[0], e[1], e[2]);
      }
      const ext = m.extensions || {};
      if (ext.KHR_materials_emissive_strength && ext.KHR_materials_emissive_strength.emissiveStrength != null) {
        mat.emissiveIntensity = ext.KHR_materials_emissive_strength.emissiveStrength;
      }
      if (alphaMode === 'MASK') {
        mat.alphaTest = m.alphaCutoff == null ? 0.5 : m.alphaCutoff;
      } else if (alphaMode === 'BLEND') {
        mat.transparent = true;
        mat.depthWrite = false;
      }
      return mat;
    });

    /* ---- 网格与节点 ---- */
    function geometry(prim) {
      const g = new THREE.BufferGeometry();
      for (const key in prim.attributes) {
        const ai = prim.attributes[key];
        const acc = json.accessors[ai];
        const n = NUM[acc.type] || 1;
        // 蒙皮属性：JOINTS_0 必须是整型索引（不能走 floatArray / normalize），
        // WEIGHTS_0 是 0..1 权重（normalized ubyte/ushort 已在 accessor() 里归一化）。
        if (key === 'JOINTS_0') {
          let a = accessor(ai);
          if (!(a instanceof Uint16Array || a instanceof Uint8Array)) a = new Uint16Array(a);
          g.setAttribute('skinIndex', new THREE.BufferAttribute(a, n));
          continue;
        }
        if (key === 'WEIGHTS_0') {
          g.setAttribute('skinWeight', new THREE.BufferAttribute(floatArray(accessor(ai)), n));
          continue;
        }
        const name = key === 'POSITION' ? 'position' : key === 'NORMAL' ? 'normal'
          : key === 'TEXCOORD_0' ? 'uv' : key === 'TEXCOORD_1' ? 'uv1' : key === 'COLOR_0' ? 'color' : null;
        if (!name) continue;
        g.setAttribute(name, new THREE.BufferAttribute(floatArray(accessor(ai)), name === 'color' && n === 4 ? 4 : n));
      }
      if (prim.indices != null) g.setIndex(new THREE.BufferAttribute(accessor(prim.indices), 1));
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      return g;
    }
    /** 顶点色是材质级开关，带 COLOR_0 的图元需要独立的材质实例 */
    function materialFor(p) {
      const base = p.material == null ? mats[0] : mats[p.material];
      if (!base) return base;
      if (p.attributes.COLOR_0) {
        if (!base.__vcMat) {
          base.__vcMat = base.clone();
          base.__vcMat.vertexColors = true;
          base.__vcMat.name = base.name;
        }
        return base.__vcMat;
      }
      return base;
    }
    // 带 skin 的节点先建成 SkinnedMesh，等 Skeleton 就绪后统一 bind
    const bindQueue = [];
    function makeMesh(p, nm, skinIndex) {
      const mesh = skinIndex == null
        ? new THREE.Mesh(geometry(p), materialFor(p))
        : new THREE.SkinnedMesh(geometry(p), materialFor(p));
      mesh.name = nm;
      if (skinIndex != null) bindQueue.push({ mesh: mesh, skin: skinIndex });
      return mesh;
    }
    function meshObject(mi, name, skinIndex) {
      const def = json.meshes[mi];
      if (def.primitives.length === 1) {
        return makeMesh(def.primitives[0], name || def.name || '', skinIndex);
      }
      const group = new THREE.Group();
      group.name = name || def.name || '';
      def.primitives.forEach((p, i) => {
        group.add(makeMesh(p, (name || def.name || 'part') + '_' + i, skinIndex));
      });
      return group;
    }
    // skin.joints 引用的节点必须是 Bone，Skeleton 才能驱动它们
    // glTF 节点名常带 PropertyBinding 保留字符（Mixamo 的 "mixamorig:Hips" 里的 ':'），
    // 而 parseTrackName 不接受 ':' → GLTFLoader 会先 sanitizeNodeName；这里必须同步做，
    // 否则 AnimationClip 的轨道名绑不到骨骼（动画静默不动）。
    const sanitizeName = (s) => (THREE.PropertyBinding && THREE.PropertyBinding.sanitizeNodeName)
      ? THREE.PropertyBinding.sanitizeNodeName(s) : s;
    const jointNodes = new Set();
    (json.skins || []).forEach((s) => (s.joints || []).forEach((j) => jointNodes.add(j)));
    const nodes = json.nodes.map((n, i) => {
      const nm = n.name == null ? null : sanitizeName(n.name);
      const o = n.mesh != null ? meshObject(n.mesh, nm, n.skin)
        : jointNodes.has(i) ? new THREE.Bone() : new THREE.Group();
      if (nm) o.name = nm;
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

    /* ---- 骨骼：json.skins → Bone 层级 + Skeleton + inverseBind ---- */
    const skeletons = (json.skins || []).map((s) => {
      const bones = (s.joints || []).map((ji) => nodes[ji]);
      let inverses = null;
      if (s.inverseBindMatrices != null) {
        const a = floatArray(accessor(s.inverseBindMatrices));
        inverses = [];
        for (let i = 0; i < a.length / 16; i++) inverses.push(new THREE.Matrix4().fromArray(a, i * 16));
      }
      return { skeleton: new THREE.Skeleton(bones, inverses), bones: bones };
    });
    const skinnedMeshes = [];
    bindQueue.forEach((e) => {
      const sk = skeletons[e.skin];
      if (!sk) return;
      // 与 GLTFLoader 一致：bindMatrix 传单位阵（不是 mesh.matrixWorld）。
      // attached 模式下 bindMatrixInverse 每帧由 matrixWorld 求逆覆盖；
      // 传 matrixWorld 会让顶点在世界空间被重复变换，蒙皮被拉成细条。
      e.mesh.bind(sk.skeleton, new THREE.Matrix4());
      skinnedMeshes.push(e.mesh);
    });

    /* ---- 动画：json.animations → AnimationClip（交给外部 AnimationMixer 播放） ---- */
    const PATH = { translation: 'position', rotation: 'quaternion', scale: 'scale', weights: 'morphTargetInfluences' };
    const animations = (json.animations || []).map((a, ai) => {
      const tracks = [];
      (a.channels || []).forEach((ch) => {
        const s = a.samplers[ch.sampler];
        const node = nodes[ch.target.node];
        const path = PATH[ch.target.path];
        if (!s || !node || !path) return;
        const times = floatArray(accessor(s.input));
        const n = NUM[json.accessors[s.output].type] || 1;
        let values = floatArray(accessor(s.output));
        // CUBICSPLINE 每段是 (inTangent, value, outTangent)，这里取 value 段并降级为线性
        if (s.interpolation === 'CUBICSPLINE') {
          const v = new Float32Array(times.length * n);
          for (let i = 0; i < times.length; i++) {
            for (let c = 0; c < n; c++) v[i * n + c] = values[(i * 3 + 1) * n + c];
          }
          values = v;
        }
        const trackName = node.name + '.' + path;
        let track;
        if (path === 'quaternion') track = new THREE.QuaternionKeyframeTrack(trackName, times, values);
        else if (path === 'morphTargetInfluences') track = new THREE.NumberKeyframeTrack(trackName, times, values);
        else track = new THREE.VectorKeyframeTrack(trackName, times, values);
        if (s.interpolation === 'STEP' && THREE.InterpolateDiscrete != null) {
          track.setInterpolation(THREE.InterpolateDiscrete);
        }
        tracks.push(track);
      });
      return new THREE.AnimationClip(a.name || 'animation_' + ai, -1, tracks);
    });

    /* ---- 枪口 / 可动件 ---- */
    const box = new THREE.Box3().setFromObject(scene);
    let minZ = Infinity;
    let sx = 0, sy = 0, n = 0;
    const v = new THREE.Vector3();
    scene.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh) return; // 蒙皮网格顶点在 bind pose，不能拿 matrixWorld 推断枪口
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
      // 骨骼/动画扩展：静态枪模这些字段为空，行为与之前完全一致
      skeletons: skeletons,
      bones: skeletons.reduce((a, s) => a.concat(s.bones), []),
      skinnedMeshes: skinnedMeshes,
      animations: animations,
    };
  };

  /**
   * 重绑定克隆：Object3D.clone(true) 不会把 SkinnedMesh.skeleton.bones
   * 重映射到克隆出来的新 Bone（three 官方用 SkeletonUtils.clone 解决，
   * 但 vendor 的 UMD 构建不含 SkeletonUtils），这里按 traverse 顺序一一对应。
   */
  GL.cloneSkinned = function (scene) {
    const cloned = scene.clone(true);
    const srcBones = [], dstBones = [];
    scene.traverse((o) => { if (o.isBone) srcBones.push(o); });
    cloned.traverse((o) => { if (o.isBone) dstBones.push(o); });
    const map = new Map();
    srcBones.forEach((b, i) => { if (dstBones[i]) map.set(b, dstBones[i]); });
    cloned.traverse((o) => {
      if (!o.isSkinnedMesh || !o.skeleton) return;
      const bones = o.skeleton.bones.map((b) => map.get(b) || b);
      const inverses = o.skeleton.boneInverses.map((m) => m.clone());
      o.bind(new THREE.Skeleton(bones, inverses), o.bindMatrix.clone());
    });
    return cloned;
  };

  GL.dataURI = dataURI;
})();
