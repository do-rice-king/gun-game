/* 碰撞、射线检测与寻路网格 */
(function () {
  'use strict';
  const FPS = window.FPS;
  const EPS = 1e-4;
  const P = (FPS.Physics = {});

  /**
   * 逐轴移动轴对齐盒体（pos 为中心）：先 X、再 Z、最后 Y，并推出重叠。
   * 水平方向判定竖直重叠时留出 TOL 容差，避免站在物体顶面时被浮点误差挤出去。
   * 返回 { ground, hitX, hitZ, ceil }。
   */
  const TOL = 1e-5;
  /**
   * 水平推出重叠：选离当前位置更近的一面，而不是按移动方向。
   * 跳蹲收脚后脚底可能落在箱体/围墙内部，此时按方向推出会把角色直接甩到
   * 盒子的另一侧（矮围墙外就是地图外，随后掉出地图）。近距离正常撞墙时
   * 最近面与移动方向的反方向一致，行为不变。
   */
  function pushOutAxis(pos, axis, half, b) {
    const lo = b.min[axis] - half - EPS;
    const hi = b.max[axis] + half + EPS;
    pos[axis] = Math.abs(pos[axis] - lo) <= Math.abs(pos[axis] - hi) ? lo : hi;
  }
  P.moveActor = function (pos, hx, hy, hz, dx, dy, dz, colliders) {
    const res = { ground: false, hitX: false, hitZ: false, ceil: false };
    let i, b;
    if (dx !== 0) {
      pos.x += dx;
      for (i = 0; i < colliders.length; i++) {
        b = colliders[i];
        if (
          pos.x + hx > b.min.x &&
          pos.x - hx < b.max.x &&
          pos.y + hy > b.min.y + TOL &&
          pos.y - hy < b.max.y - TOL &&
          pos.z + hz > b.min.z &&
          pos.z - hz < b.max.z
        ) {
          pushOutAxis(pos, 'x', hx, b);
          res.hitX = true;
        }
      }
    }
    if (dz !== 0) {
      pos.z += dz;
      for (i = 0; i < colliders.length; i++) {
        b = colliders[i];
        if (
          pos.x + hx > b.min.x &&
          pos.x - hx < b.max.x &&
          pos.y + hy > b.min.y + TOL &&
          pos.y - hy < b.max.y - TOL &&
          pos.z + hz > b.min.z &&
          pos.z - hz < b.max.z
        ) {
          pushOutAxis(pos, 'z', hz, b);
          res.hitZ = true;
        }
      }
    }
    if (dy !== 0) {
      pos.y += dy;
      for (i = 0; i < colliders.length; i++) {
        b = colliders[i];
        if (
          pos.x + hx > b.min.x &&
          pos.x - hx < b.max.x &&
          pos.y + hy > b.min.y &&
          pos.y - hy < b.max.y &&
          pos.z + hz > b.min.z &&
          pos.z - hz < b.max.z
        ) {
          if (dy < 0) {
            pos.y = b.max.y + hy + EPS;
            res.ground = true;
          } else {
            pos.y = b.min.y - hy - EPS;
            res.ceil = true;
          }
        }
      }
    }
    return res;
  };

  /** 碰撞体 XZ 均匀网格索引：按 colliders 数组身份缓存，切图后自动失效（新数组） */
  const rayGrids = new WeakMap();
  const RAY_CELL = 6;
  function rayGridFor(colliders) {
    let g = rayGrids.get(colliders);
    if (g || !colliders.length) return g;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (b.min.x < minX) minX = b.min.x;
      if (b.max.x > maxX) maxX = b.max.x;
      if (b.min.z < minZ) minZ = b.min.z;
      if (b.max.z > maxZ) maxZ = b.max.z;
    }
    const cols = Math.max(1, Math.min(128, Math.ceil((maxX - minX) / RAY_CELL) + 1));
    const rows = Math.max(1, Math.min(128, Math.ceil((maxZ - minZ) / RAY_CELL) + 1));
    const buckets = new Array(cols * rows);
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      const c0 = Math.max(0, Math.min(cols - 1, Math.floor((b.min.x - minX) / RAY_CELL)));
      const c1 = Math.max(0, Math.min(cols - 1, Math.floor((b.max.x - minX) / RAY_CELL)));
      const r0 = Math.max(0, Math.min(rows - 1, Math.floor((b.min.z - minZ) / RAY_CELL)));
      const r1 = Math.max(0, Math.min(rows - 1, Math.floor((b.max.z - minZ) / RAY_CELL)));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const k = r * cols + c;
          (buckets[k] || (buckets[k] = [])).push(b);
        }
      }
    }
    g = { x0: minX, z0: minZ, cell: RAY_CELL, cols: cols, rows: rows, buckets: buckets };
    rayGrids.set(colliders, g);
    return g;
  }

  /** 射线与场景盒体求交，返回最近命中 { t, box, nx, ny, nz } 或 null */
  P.raycast = function (ox, oy, oz, dx, dy, dz, maxT, colliders) {
    let bestT = maxT;
    let hit = null;
    let hnx = 0;
    let hny = 0;
    let hnz = 0;
    const test = (b) => {
      if (b.noBullet) return;
      let tmin = 0;
      let tmax = bestT;
      let axis = -1;
      let sign = 0;
      let t1, t2, s;
      // X
      if (Math.abs(dx) < 1e-9) {
        if (ox < b.min.x || ox > b.max.x) return;
      } else {
        t1 = (b.min.x - ox) / dx;
        t2 = (b.max.x - ox) / dx;
        s = -1;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
          s = 1;
        }
        if (t1 > tmin) {
          tmin = t1;
          axis = 0;
          sign = s;
        }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return;
      }
      // Y
      if (Math.abs(dy) < 1e-9) {
        if (oy < b.min.y || oy > b.max.y) return;
      } else {
        t1 = (b.min.y - oy) / dy;
        t2 = (b.max.y - oy) / dy;
        s = -1;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
          s = 1;
        }
        if (t1 > tmin) {
          tmin = t1;
          axis = 1;
          sign = s;
        }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return;
      }
      // Z
      if (Math.abs(dz) < 1e-9) {
        if (oz < b.min.z || oz > b.max.z) return;
      } else {
        t1 = (b.min.z - oz) / dz;
        t2 = (b.max.z - oz) / dz;
        s = -1;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
          s = 1;
        }
        if (t1 > tmin) {
          tmin = t1;
          axis = 2;
          sign = s;
        }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return;
      }
      if (axis < 0) return; // 起点在盒内，忽略
      if (tmin < bestT) {
        bestT = tmin;
        hit = b;
        hnx = axis === 0 ? sign : 0;
        hny = axis === 1 ? sign : 0;
        hnz = axis === 2 ? sign : 0;
      }
    };

    const grid = colliders.length > 24 ? rayGridFor(colliders) : null;
    if (!grid) {
      for (let i = 0; i < colliders.length; i++) test(colliders[i]);
    } else {
      // 沿射线在 XZ 网格上做 DDA，只检查经过的格子（起点在网格外时钳到边界格）
      let cx = Math.floor((ox - grid.x0) / grid.cell);
      let cz = Math.floor((oz - grid.z0) / grid.cell);
      cx = Math.max(0, Math.min(grid.cols - 1, cx));
      cz = Math.max(0, Math.min(grid.rows - 1, cz));
      const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
      const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;
      const dtX = stepX ? Math.abs(grid.cell / dx) : Infinity;
      const dtZ = stepZ ? Math.abs(grid.cell / dz) : Infinity;
      let tmX = stepX > 0 ? (grid.x0 + (cx + 1) * grid.cell - ox) / dx : stepX < 0 ? (grid.x0 + cx * grid.cell - ox) / dx : Infinity;
      let tmZ = stepZ > 0 ? (grid.z0 + (cz + 1) * grid.cell - oz) / dz : stepZ < 0 ? (grid.z0 + cz * grid.cell - oz) / dz : Infinity;
      let t = 0;
      for (;;) {
        const bucket = grid.buckets[cz * grid.cols + cx];
        if (bucket) for (let i = 0; i < bucket.length; i++) test(bucket[i]);
        if (!stepX && !stepZ) break;
        if (tmX < tmZ) {
          t = tmX;
          if (t > bestT) break;
          tmX += dtX;
          cx += stepX;
        } else {
          t = tmZ;
          if (t > bestT) break;
          tmZ += dtZ;
          cz += stepZ;
        }
        if (cx < 0 || cx >= grid.cols || cz < 0 || cz >= grid.rows) break;
      }
    }
    return hit ? { t: bestT, box: hit, nx: hnx, ny: hny, nz: hnz } : null;
  };

  /**
   * 线段 AB 是否与球（球心 c、半径 r）相交。
   * 用于烟雾遮挡视线：Bot 的视线段穿过烟云球即视为被挡住。
   * 起点已在球内也算相交。
   */
  P.segHitsSphere = function (ax, ay, az, bx, by, bz, cx, cy, cz, r) {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const fx = ax - cx;
    const fy = ay - cy;
    const fz = az - cz;
    const a = dx * dx + dy * dy + dz * dz;
    if (a < 1e-9) {
      // 退化线段：看起点是否在球内
      return fx * fx + fy * fy + fz * fz <= r * r;
    }
    const b = 2 * (fx * dx + fy * dy + fz * dz);
    const c = fx * fx + fy * fy + fz * fz - r * r;
    if (c <= 0) return true; // 起点在球内
    const disc = b * b - 4 * a * c;
    if (disc < 0) return false;
    const sq = Math.sqrt(disc);
    const t1 = (-b - sq) / (2 * a);
    const t2 = (-b + sq) / (2 * a);
    return (t1 >= 0 && t1 <= 1) || (t2 >= 0 && t2 <= 1);
  };

  /**
   * 两点之间是否无遮挡。
   * penMax > 0 时可穿透至多 penMax 层带 pen 标记的木箱（与 G.fireBullet 的穿透规则一致）；
   * 墙/集装箱等非 pen 盒体仍然遮挡。默认 0 = 原行为（所有实体盒体都遮挡）。
   */
  P.los = function (ax, ay, az, bx, by, bz, colliders, penMax) {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < 1e-4) return true;
    const ux = dx / d;
    const uy = dy / d;
    const uz = dz / d;
    const maxPen = penMax > 0 ? penMax : 0;
    let t = 0;
    for (let seg = 0; seg <= maxPen; seg++) {
      const h = P.raycast(ax + ux * t, ay + uy * t, az + uz * t, ux, uy, uz, d - t, colliders);
      if (!h) return true;
      if (h.box.pen && seg < maxPen) {
        t += h.t + 0.002;
        if (t >= d) return true;
        continue;
      }
      return false;
    }
    return false;
  };

  const HEAD_Y = 1.56;
  const HEAD_R = 0.21;
  const BODY_HALF = 0.3;
  const BODY_TOP = 1.42;
  const LEG_TOP = 0.75;

  /**
   * 受击盒收脚量登记表：pos（角色脚底坐标对象）→ 脚底抬起高度（footLift）。
   * 玩家每帧登记当前收脚量，命中判定据此把受击盒下沿抬到与移动碰撞盒下沿一致；
   * 未登记的角色（Bot 等）收脚量按 0 处理，受击判定与改动前完全一致。
   */
  const hitLifts = new WeakMap();

  /** 登记角色当前收脚量：脚底相对 pos.y 抬起的高度 */
  P.setHitLift = function (pos, lift) {
    if (pos) hitLifts.set(pos, lift > 0 ? lift : 0);
  };

  /** 读取角色当前收脚量；未登记视为 0 */
  P.getHitLift = function (pos) {
    return (pos && hitLifts.get(pos)) || 0;
  };

  /**
   * 受击盒几何（命中判定与 Bot 瞄准共用的唯一来源）：pos 为脚底，crouch 为下蹲程度 0~1。
   * - 下沿 base：已登记收脚量的角色随移动碰撞盒下沿一起抬高（收脚抬腿）。
   * - 下蹲压缩按 (1 - footLift / tuckLift) 折算：收脚抬升本身已经让出了躯干上半段的高度，
   *   收满脚时不再叠加下蹲压低，否则同一段高度被压缩两次（改动前受击盒顶比碰撞盒顶低 0.37）。
   * - 头顶 top = 头部球心 + HEAD_R；站立 1.77 与碰撞盒顶 1.80 的 3 cm 差是改动前就有的基准。
   * 返回共享临时对象（每帧每枪都会调用，不产生垃圾），调用方立即取值，不要长期持有。
   */
  const _hb = { base: 0, headY: 0, bodyTop: 0, legTop: 0, top: 0 };
  P.hitBox = function (pos, crouch) {
    const lift = hitLifts.get(pos) || 0;
    const tuckLift = FPS.PLAYER.tuckLift;
    const k = tuckLift > 0 ? Math.max(0, 1 - lift / tuckLift) : 1;
    const c = (crouch || 0) * k;
    _hb.base = pos.y + lift;
    _hb.headY = pos.y + HEAD_Y - c * 0.34;
    _hb.bodyTop = pos.y + BODY_TOP - c * 0.4;
    _hb.legTop = pos.y + LEG_TOP - c * 0.25;
    _hb.top = _hb.headY + HEAD_R;
    return _hb;
  };

  /**
   * Bot 瞄准点高度：真实受击盒身体盒的 1/1.42 高度处（旧硬编码 1.00 与身体盒顶 1.42 的比例）。
   * 站立仍是 1.0000（Bot 打 Bot 逐位不变），地面下蹲 0.7183（原 0.72，-1.7 mm），
   * 收脚时落在真实身体盒内 1.1331（原 0.72，比受击盒中心低 0.21）。
   */
  const AIM_FRAC = 1 / BODY_TOP;
  P.aimY = function (pos, crouch) {
    const hb = P.hitBox(pos, crouch);
    return hb.base + (hb.bodyTop - hb.base) * AIM_FRAC;
  };

  /**
   * 射线与角色命中盒（头部球 + 身体盒），返回 { t, zone } 或 null。pos 为脚底。
   * 几何全部取自 P.hitBox：头、身、腿的分界随下蹲与收脚一起变化。
   */
  P.rayHitActor = function (ox, oy, oz, dx, dy, dz, maxT, pos, crouch) {
    let best = maxT;
    let zone = null;
    const hb = P.hitBox(pos, crouch);
    // 头
    const cx = ox - pos.x;
    const cy = oy - hb.headY;
    const cz = oz - pos.z;
    const b = cx * dx + cy * dy + cz * dz;
    const c2 = cx * cx + cy * cy + cz * cz - HEAD_R * HEAD_R;
    const disc = b * b - c2;
    if (disc >= 0) {
      const t = -b - Math.sqrt(disc);
      if (t >= 0 && t < best) {
        best = t;
        zone = 'head';
      }
    }
    // 身体
    let tmin = 0;
    let tmax = best;
    let ok = true;
    for (let a = 0; a < 3 && ok; a++) {
      let minV, maxV, oV, dV;
      if (a === 0) {
        minV = pos.x - BODY_HALF; maxV = pos.x + BODY_HALF; oV = ox; dV = dx;
      } else if (a === 1) {
        minV = hb.base; maxV = hb.bodyTop; oV = oy; dV = dy;
      } else {
        minV = pos.z - BODY_HALF; maxV = pos.z + BODY_HALF; oV = oz; dV = dz;
      }
      if (Math.abs(dV) < 1e-9) {
        if (oV < minV || oV > maxV) ok = false;
      } else {
        let t1 = (minV - oV) / dV;
        let t2 = (maxV - oV) / dV;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) ok = false;
      }
    }
    if (ok && tmin < best) {
      best = tmin;
      const hy = oy + dy * tmin;
      zone = hy < hb.legTop ? 'leg' : 'body';
    }
    return zone ? { t: best, zone: zone } : null;
  };

  /* ================= 寻路网格 ================= */
  const N = (FPS.Nav = {});

  N.build = function (colliders, bounds, cell, radius) {
    const cols = Math.round((bounds.x1 - bounds.x0) / cell);
    const rows = Math.round((bounds.z1 - bounds.z0) / cell);
    const blocked = new Uint8Array(cols * rows);
    const cost = new Float32Array(cols * rows);
    const obs = colliders.filter((b) => !b.noBullet && b.min.y < 1.0 && b.max.y > 0.2);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = bounds.x0 + (c + 0.5) * cell;
        const z = bounds.z0 + (r + 0.5) * cell;
        let blk = 0;
        for (let i = 0; i < obs.length; i++) {
          const b = obs[i];
          if (x > b.min.x - radius && x < b.max.x + radius && z > b.min.z - radius && z < b.max.z + radius) {
            blk = 1;
            break;
          }
        }
        blocked[r * cols + c] = blk;
      }
    }
    // 贴墙格子增加代价，让 AI 尽量走在通道中间
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        if (blocked[idx]) continue;
        let n = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr < 0 || cc < 0 || rr >= rows || cc >= cols || blocked[rr * cols + cc]) n++;
          }
        }
        cost[idx] = 1 + n * 0.35;
      }
    }
    return { cols: cols, rows: rows, cell: cell, x0: bounds.x0, z0: bounds.z0, blocked: blocked, cost: cost };
  };

  function cellOf(grid, x, z) {
    const c = Math.floor((x - grid.x0) / grid.cell);
    const r = Math.floor((z - grid.z0) / grid.cell);
    if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) return -1;
    return r * grid.cols + c;
  }

  function cellX(grid, idx) {
    return grid.x0 + ((idx % grid.cols) + 0.5) * grid.cell;
  }

  function cellZ(grid, idx) {
    return grid.z0 + (Math.floor(idx / grid.cols) + 0.5) * grid.cell;
  }

  N.isFree = function (grid, x, z) {
    const i = cellOf(grid, x, z);
    return i >= 0 && !grid.blocked[i];
  };

  N.nearestFree = function (grid, x, z) {
    const i = cellOf(grid, x, z);
    if (i >= 0 && !grid.blocked[i]) return i;
    const c0 = Math.floor((x - grid.x0) / grid.cell);
    const r0 = Math.floor((z - grid.z0) / grid.cell);
    for (let rad = 1; rad <= 14; rad++) {
      let best = -1;
      let bestD = Infinity;
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
          const c = c0 + dc;
          const r = r0 + dr;
          if (c < 0 || r < 0 || c >= grid.cols || r >= grid.rows) continue;
          const idx = r * grid.cols + c;
          if (grid.blocked[idx]) continue;
          const d = dr * dr + dc * dc;
          if (d < bestD) {
            bestD = d;
            best = idx;
          }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  };

  N.lineFree = function (grid, ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(d / (grid.cell * 0.25)));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      if (!N.isFree(grid, ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  };

  let gScore = null;
  let fScore = null;
  let came = null;
  let closed = null;
  let gStamp = null;
  let cameStamp = null;
  let closedStamp = null;
  let stamp = 0;
  const heap = [];

  function heapPush(i) {
    heap.push(i);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (fScore[heap[p]] <= fScore[heap[k]]) break;
      const tmp = heap[p];
      heap[p] = heap[k];
      heap[k] = tmp;
      k = p;
    }
  }

  function heapPop() {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      const n = heap.length;
      for (;;) {
        const l = k * 2 + 1;
        const r = l + 1;
        let m = k;
        if (l < n && fScore[heap[l]] < fScore[heap[m]]) m = l;
        if (r < n && fScore[heap[r]] < fScore[heap[m]]) m = r;
        if (m === k) break;
        const tmp = heap[m];
        heap[m] = heap[k];
        heap[k] = tmp;
        k = m;
      }
    }
    return top;
  }

  /** A* 寻路，返回平滑后的路径点数组 [{x,z}, ...]（不含起点），找不到返回 null */
  N.findPath = function (grid, sx, sz, tx, tz) {
    const start = N.nearestFree(grid, sx, sz);
    const goal = N.nearestFree(grid, tx, tz);
    if (start < 0 || goal < 0) return null;
    const cols = grid.cols;
    const rows = grid.rows;
    const n = cols * rows;
    if (!gScore || gScore.length !== n) {
      gScore = new Float32Array(n);
      fScore = new Float32Array(n);
      came = new Int32Array(n);
      closed = new Uint8Array(n);
      gStamp = new Int32Array(n);
      cameStamp = new Int32Array(n);
      closedStamp = new Int32Array(n);
    }
    // 版本戳代替全量 fill：只有本次寻路标记过的格子才有有效数据
    stamp++;
    if (stamp >= 0x7ffffffe) {
      gStamp.fill(0);
      cameStamp.fill(0);
      closedStamp.fill(0);
      stamp = 1;
    }
    const gAt = (i) => (gStamp[i] === stamp ? gScore[i] : Infinity);
    const closedAt = (i) => closedStamp[i] === stamp && closed[i] === 1;
    heap.length = 0;

    const gc = goal % cols;
    const gr = (goal - gc) / cols;
    const h = (idx) => {
      const c = idx % cols;
      const r = (idx - c) / cols;
      const dx = Math.abs(c - gc);
      const dz = Math.abs(r - gr);
      return dx + dz + (1.4142 - 2) * Math.min(dx, dz);
    };

    gStamp[start] = stamp;
    gScore[start] = 0;
    fScore[start] = h(start);
    heapPush(start);
    let found = false;
    while (heap.length) {
      const cur = heapPop();
      if (closedAt(cur)) continue;
      if (cur === goal) {
        found = true;
        break;
      }
      closedStamp[cur] = stamp;
      closed[cur] = 1;
      const c = cur % cols;
      const r = (cur - c) / cols;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nc = c + dc;
          const nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
          const ni = nr * cols + nc;
          if (grid.blocked[ni] || closedAt(ni)) continue;
          if (dr && dc && (grid.blocked[r * cols + nc] || grid.blocked[nr * cols + c])) continue;
          const ng = gAt(cur) + (dr && dc ? 1.4142 : 1) * grid.cost[ni];
          if (ng < gAt(ni)) {
            gStamp[ni] = stamp;
            gScore[ni] = ng;
            cameStamp[ni] = stamp;
            came[ni] = cur;
            fScore[ni] = ng + h(ni);
            heapPush(ni);
          }
        }
      }
    }
    if (!found) return null;

    const pts = [];
    for (let i = goal; i !== -1; i = cameStamp[i] === stamp ? came[i] : -1) pts.push({ x: cellX(grid, i), z: cellZ(grid, i) });
    pts.reverse();
    pts[0] = { x: sx, z: sz };
    if (N.isFree(grid, tx, tz)) pts[pts.length - 1] = { x: tx, z: tz };

    // 拉直：能直线到达就跳过中间点
    const out = [];
    let i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      while (j > i + 1 && !N.lineFree(grid, pts[i].x, pts[i].z, pts[j].x, pts[j].z)) j--;
      out.push(pts[j]);
      i = j;
    }
    return out;
  };
})();
