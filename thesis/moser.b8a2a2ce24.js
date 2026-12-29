/* ==========================================================================
   Ocula Exact Cauchy-Moser Density Flow Solver & Source-Space Resampler
   Implements Appendix Eq. (S1)-(S2) + Un-Distorted Source-Space Reconstruction:
     - Cauchy density profile k_g(p) = (1 + ||p - p_g||^2 / lambda^2)^-1
     - Boundary truncation compensation preserving unit mean & peak density
     - 2D DCT-II Neumann Poisson solver: Delta psi = 1 - rho_g
     - RK4 Moser flow integration preserving image boundaries
     - True Un-Distorted Resampling Reconstruction (Slide 80 style):
       Samples source -> regular 60-patch buffer -> reconstructs back in
       true source coordinates via inverse Moser LUT so users see EXACT
       retained effective resolution (x1.8-x2.4 vs Uniform x1.00) with
       ZERO misleading fisheye distortion!
   ========================================================================== */

window.OculaMoser = (function () {
  const NX = 24;
  const NY = 16;
  const R_PARAM = 0.10; // exact r = 0.10 from appendix.tex

  function makeDctTable(N) {
    const table = new Float64Array(N * N);
    const s0 = Math.sqrt(1 / N);
    const sk = Math.sqrt(2 / N);
    for (let k = 0; k < N; k++) {
      const scale = k === 0 ? s0 : sk;
      for (let n = 0; n < N; n++) {
        table[k * N + n] = scale * Math.cos((Math.PI * (n + 0.5) * k) / N);
      }
    }
    return table;
  }

  const DCT_X = makeDctTable(NX);
  const DCT_Y = makeDctTable(NY);

  const rhoBuf = new Float64Array(NX * NY);
  const rhsBuf = new Float64Array(NX * NY);
  const tmpBuf = new Float64Array(NX * NY);
  const specBuf = new Float64Array(NX * NY);
  const psiBuf = new Float64Array(NX * NY);
  const gxFace = new Float64Array((NX + 1) * NY);
  const gyFace = new Float64Array(NX * (NY + 1));

  function dct2Forward(src, dst) {
    for (let j = 0; j < NY; j++) {
      const rowOff = j * NX;
      for (let kx = 0; kx < NX; kx++) {
        let sum = 0;
        const cOff = kx * NX;
        for (let i = 0; i < NX; i++) sum += src[rowOff + i] * DCT_X[cOff + i];
        tmpBuf[rowOff + kx] = sum;
      }
    }
    for (let kx = 0; kx < NX; kx++) {
      for (let ky = 0; ky < NY; ky++) {
        let sum = 0;
        const cOff = ky * NY;
        for (let j = 0; j < NY; j++) sum += tmpBuf[j * NX + kx] * DCT_Y[cOff + j];
        dst[ky * NX + kx] = sum;
      }
    }
  }

  function dct2Inverse(src, dst) {
    for (let kx = 0; kx < NX; kx++) {
      for (let j = 0; j < NY; j++) {
        let sum = 0;
        for (let ky = 0; ky < NY; ky++) sum += src[ky * NX + kx] * DCT_Y[ky * NY + j];
        tmpBuf[j * NX + kx] = sum;
      }
    }
    for (let j = 0; j < NY; j++) {
      const rowOff = j * NX;
      for (let i = 0; i < NX; i++) {
        let sum = 0;
        for (let kx = 0; kx < NX; kx++) sum += tmpBuf[rowOff + kx] * DCT_X[kx * NX + i];
        dst[rowOff + i] = sum;
      }
    }
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function sampleCellField(buf, x, y, A) {
    const fx = clamp((x / A) * NX - 0.5, 0, NX - 1.0001);
    const fy = clamp(y * NY - 0.5, 0, NY - 1.0001);
    const i0 = fx | 0, j0 = fy | 0;
    const tx = fx - i0, ty = fy - j0;
    const i1 = i0 + 1 < NX ? i0 + 1 : NX - 1;
    const j1 = j0 + 1 < NY ? j0 + 1 : NY - 1;
    const a = buf[j0 * NX + i0] * (1 - tx) + buf[j0 * NX + i1] * tx;
    const b = buf[j1 * NX + i0] * (1 - tx) + buf[j1 * NX + i1] * tx;
    return a * (1 - ty) + b * ty;
  }

  function sampleGx(x, y, A) {
    const fx = clamp((x / A) * NX, 0, NX);
    const fy = clamp(y * NY - 0.5, 0, NY - 1.0001);
    const i0 = Math.min(fx | 0, NX - 1);
    const j0 = fy | 0;
    const tx = fx - i0, ty = fy - j0;
    const i1 = i0 + 1;
    const j1 = j0 + 1 < NY ? j0 + 1 : NY - 1;
    const stride = NX + 1;
    const a = gxFace[j0 * stride + i0] * (1 - tx) + gxFace[j0 * stride + i1] * tx;
    const b = gxFace[j1 * stride + i0] * (1 - tx) + gxFace[j1 * stride + i1] * tx;
    return a * (1 - ty) + b * ty;
  }

  function sampleGy(x, y, A) {
    const fx = clamp((x / A) * NX - 0.5, 0, NX - 1.0001);
    const fy = clamp(y * NY, 0, NY);
    const i0 = fx | 0;
    const j0 = Math.min(fy | 0, NY - 1);
    const tx = fx - i0, ty = fy - j0;
    const i1 = i0 + 1 < NX ? i0 + 1 : NX - 1;
    const j1 = j0 + 1;
    const a = gyFace[j0 * NX + i0] * (1 - tx) + gyFace[j0 * NX + i1] * tx;
    const b = gyFace[j1 * NX + i0] * (1 - tx) + gyFace[j1 * NX + i1] * tx;
    return a * (1 - ty) + b * ty;
  }

  // Solve exact Cauchy-Moser warp corners in normalized [0, 1]^2
  function solveMoserGrid(gxNorm, gyNorm, alpha, aspect, cols, rows, rParam) {
    const A = aspect || 16 / 9;
    const rUse = rParam || R_PARAM;
    const gx = clamp(gxNorm, 0.01, 0.99);
    const gy = clamp(gyNorm, 0.01, 0.99);

    const pts = new Float32Array((cols + 1) * (rows + 1) * 2);
    if (alpha <= 0.002) {
      let idx = 0;
      for (let r = 0; r <= rows; r++) {
        const v = r / rows;
        for (let c = 0; c <= cols; c++) {
          pts[idx++] = c / cols;
          pts[idx++] = v;
        }
      }
      return { pts, cols, rows, peakLinear: 1.0 };
    }

    const hx = A / NX;
    const hy = 1.0 / NY;
    const lam2 = 4.0 * rUse * rUse * (A / Math.PI);
    const pgx = gx * A;
    const pgy = gy;
    const cx = 0.5 * A;
    const cy = 0.5;

    let sumG = 0;
    let sumC = 0;
    for (let j = 0; j < NY; j++) {
      const py = (j + 0.5) * hy;
      const dyg = py - pgy;
      const dyc = py - cy;
      for (let i = 0; i < NX; i++) {
        const px = (i + 0.5) * hx;
        const dxg = px - pgx;
        const dxc = px - cx;
        const kg = 1.0 / (1.0 + (dxg * dxg + dyg * dyg) / lam2);
        const kc = 1.0 / (1.0 + (dxc * dxc + dyc * dyc) / lam2);
        rhoBuf[j * NX + i] = kg;
        sumG += kg;
        sumC += kc;
      }
    }
    const mg = sumG / (NX * NY);
    const mc = sumC / (NX * NY);
    const scale = (alpha * (1.0 - mc)) / (mc * Math.max(1e-6, 1.0 - mg));
    const peakDensity = 1.0 + (alpha * (1.0 - mc)) / mc;

    for (let k = 0; k < NX * NY; k++) {
      const rho = 1.0 + scale * (rhoBuf[k] - mg);
      rhoBuf[k] = rho;
      rhsBuf[k] = 1.0 - rho;
    }

    dct2Forward(rhsBuf, specBuf);
    const invHx2 = 1.0 / (hx * hx);
    const invHy2 = 1.0 / (hy * hy);
    specBuf[0] = 0;
    for (let ky = 0; ky < NY; ky++) {
      const eigY = (2.0 * Math.cos((Math.PI * ky) / NY) - 2.0) * invHy2;
      for (let kx = 0; kx < NX; kx++) {
        if (kx === 0 && ky === 0) continue;
        const eigX = (2.0 * Math.cos((Math.PI * kx) / NX) - 2.0) * invHx2;
        specBuf[ky * NX + kx] /= (eigX + eigY);
      }
    }
    dct2Inverse(specBuf, psiBuf);

    const strideX = NX + 1;
    for (let j = 0; j < NY; j++) {
      gxFace[j * strideX + 0] = 0;
      gxFace[j * strideX + NX] = 0;
      for (let i = 1; i < NX; i++) {
        gxFace[j * strideX + i] = (psiBuf[j * NX + i] - psiBuf[j * NX + (i - 1)]) / hx;
      }
    }
    for (let i = 0; i < NX; i++) {
      gyFace[0 * NX + i] = 0;
      gyFace[NY * NX + i] = 0;
    }
    for (let j = 1; j < NY; j++) {
      for (let i = 0; i < NX; i++) {
        gyFace[j * NX + i] = (psiBuf[j * NX + i] - psiBuf[(j - 1) * NX + i]) / hy;
      }
    }

    const STEPS = 10;
    const dt = 1.0 / STEPS;
    function vel(x, y, tau, out) {
      const rho = sampleCellField(rhoBuf, x, y, A);
      const denom = Math.max(0.08, 1.0 + tau * (rho - 1.0));
      out[0] = sampleGx(x, y, A) / denom;
      out[1] = sampleGy(x, y, A) / denom;
    }

    const k1 = [0, 0], k2 = [0, 0], k3 = [0, 0], k4 = [0, 0];
    let idx = 0;
    for (let r = 0; r <= rows; r++) {
      const y0 = r / rows;
      for (let c = 0; c <= cols; c++) {
        let x = (c / cols) * A;
        let y = y0;
        for (let s = 0; s < STEPS; s++) {
          const tau = s * dt;
          vel(x, y, tau, k1);
          const x2 = clamp(x + 0.5 * dt * k1[0], 0, A);
          const y2 = clamp(y + 0.5 * dt * k1[1], 0, 1);
          vel(x2, y2, tau + 0.5 * dt, k2);
          const x3 = clamp(x + 0.5 * dt * k2[0], 0, A);
          const y3 = clamp(y + 0.5 * dt * k2[1], 0, 1);
          vel(x3, y3, tau + 0.5 * dt, k3);
          const x4 = clamp(x + dt * k3[0], 0, A);
          const y4 = clamp(y + dt * k3[1], 0, 1);
          vel(x4, y4, tau + dt, k4);
          x = clamp(x + (dt / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]), 0, A);
          y = clamp(y + (dt / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]), 0, 1);
        }
        pts[idx++] = x / A;
        pts[idx++] = y;
      }
    }

    return {
      pts,
      cols,
      rows,
      peakLinear: Math.sqrt(Math.max(1.0, peakDensity))
    };
  }

  // Locate a normalized source point inside the warped grid; returns its fractional
  // output-grid coordinates [u, v] in cell units (e.g. [4.5, 2.5] = centre of cell (4, 2)).
  function triWeights(px, py, x0, y0, x1, y1, x2, y2) {
    const d = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
    if (Math.abs(d) < 1e-12) return null;
    const w0 = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) / d;
    const w1 = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) / d;
    const w2 = 1 - w0 - w1;
    if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) return null;
    return [w0, w1, w2];
  }

  function gridCoordOf(grid, x, y) {
    const { pts, cols, rows } = grid;
    const stride = cols + 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i00 = (r * stride + c) * 2;
        const i10 = i00 + 2;
        const i01 = ((r + 1) * stride + c) * 2;
        const i11 = i01 + 2;
        const a = triWeights(x, y, pts[i00], pts[i00 + 1], pts[i10], pts[i10 + 1], pts[i11], pts[i11 + 1]);
        if (a) return [c + a[1] + a[2], r + a[2]];
        const b = triWeights(x, y, pts[i00], pts[i00 + 1], pts[i11], pts[i11 + 1], pts[i01], pts[i01 + 1]);
        if (b) return [c + b[1], r + b[1] + b[2]];
      }
    }
    return null;
  }

  // Soft "plus" mask in cell units — reproduces the paper's foveal cross
  // (2×2 core + one-cell arms when the gaze sits on a patch corner).
  function plusMask(du, dv, arm, half) {
    const a = Math.abs(du);
    const b = Math.abs(dv);
    const d = Math.min(Math.max(a / arm, b / half), Math.max(a / half, b / arm));
    if (d <= 0.82) return 1;
    if (d >= 1.12) return 0;
    const t = (d - 0.82) / 0.3;
    return 1 - t * t * (3 - 2 * t);
  }

  // Paper-style translucent blue foveal cells around the gaze.
  // style: { fill, stroke, lineWidth, dash }
  function drawFoveaCells(ctx, grid, w, h, gx, gy, style) {
    const st = style || {};
    const { pts, cols, rows } = grid;
    const stride = cols + 1;
    const uv = gridCoordOf(grid, gx, gy);
    const fillA = st.fill == null ? 0.32 : st.fill;
    const strokeA = st.stroke == null ? 0.85 : st.stroke;
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineWidth = st.lineWidth || 1.4;
    if (st.dash) ctx.setLineDash(st.dash);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let wgt;
        const p00 = (r * stride + c) * 2;
        const p10 = (r * stride + c + 1) * 2;
        const p01 = ((r + 1) * stride + c) * 2;
        const p11 = ((r + 1) * stride + c + 1) * 2;
        if (uv) {
          wgt = plusMask(c + 0.5 - uv[0], r + 0.5 - uv[1], 2.0, 1.0);
        } else {
          const mx = 0.25 * (pts[p00] + pts[p10] + pts[p01] + pts[p11]);
          const my = 0.25 * (pts[p00 + 1] + pts[p10 + 1] + pts[p01 + 1] + pts[p11 + 1]);
          wgt = Math.max(0, 1 - Math.hypot((mx - gx) * w, (my - gy) * h) / (Math.min(w, h) * 0.22));
        }
        if (wgt < 0.02) continue;
        ctx.beginPath();
        ctx.moveTo(pts[p00] * w, pts[p00 + 1] * h);
        ctx.lineTo(pts[p10] * w, pts[p10 + 1] * h);
        ctx.lineTo(pts[p11] * w, pts[p11 + 1] * h);
        ctx.lineTo(pts[p01] * w, pts[p01 + 1] * h);
        ctx.closePath();
        ctx.fillStyle = `rgba(83, 142, 242, ${(fillA * wgt).toFixed(3)})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(38, 100, 220, ${(strokeA * wgt).toFixed(3)})`;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Helper: Compute centered ROI crop rectangle around gaze clamped inside [0,1]^2
  function makeRoiBox(gx, gy, boxW, boxH) {
    const bw = boxW || 0.34;
    const bh = boxH || 0.36;
    const x = clamp(gx - bw * 0.5, 0.015, 0.985 - bw);
    const y = clamp(gy - bh * 0.5, 0.015, 0.985 - bh);
    return [x, y, bw, bh];
  }

  // Build exact inverse Moser lookup table (source [sx,sy] -> encoder [u,v] in [0,1]^2)
  // via exact 2-triangle barycentric rasterization of every forward Moser quad (<0.12 ms!)
  const INV_W = 80;
  const INV_H = 48;
  const invU = new Float32Array(INV_W * INV_H);
  const invV = new Float32Array(INV_W * INV_H);

  function rasterTri(x0, y0, u0, v0, x1, y1, u1, v1, x2, y2, u2, v2) {
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxX = Math.min(INV_W - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(INV_H - 1, Math.ceil(Math.max(y0, y1, y2)));
    const denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
    if (Math.abs(denom) < 1e-8) return;
    const invD = 1.0 / denom;

    for (let j = minY; j <= maxY; j++) {
      const py = j + 0.5;
      for (let i = minX; i <= maxX; i++) {
        const px = i + 0.5;
        const w0 = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) * invD;
        const w1 = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) * invD;
        const w2 = 1.0 - w0 - w1;
        if (w0 >= -0.02 && w1 >= -0.02 && w2 >= -0.02) {
          const idx = j * INV_W + i;
          invU[idx] = clamp(w0 * u0 + w1 * u1 + w2 * u2, 0, 1);
          invV[idx] = clamp(w0 * v0 + w1 * v1 + w2 * v2, 0, 1);
        }
      }
    }
  }

  function buildInverseLUT(grid) {
    const { pts, cols, rows } = grid;
    const stride = cols + 1;
    for (let r = 0; r < rows; r++) {
      const v0 = r / rows;
      const v1 = (r + 1) / rows;
      for (let c = 0; c < cols; c++) {
        const u0 = c / cols;
        const u1 = (c + 1) / cols;
        const i00 = (r * stride + c) * 2;
        const i10 = (r * stride + c + 1) * 2;
        const i01 = ((r + 1) * stride + c) * 2;
        const i11 = ((r + 1) * stride + c + 1) * 2;

        const x00 = pts[i00] * INV_W, y00 = pts[i00 + 1] * INV_H;
        const x10 = pts[i10] * INV_W, y10 = pts[i10 + 1] * INV_H;
        const x01 = pts[i01] * INV_W, y01 = pts[i01 + 1] * INV_H;
        const x11 = pts[i11] * INV_W, y11 = pts[i11 + 1] * INV_H;

        rasterTri(x00, y00, u0, v0, x10, y10, u1, v0, x11, y11, u1, v1);
        rasterTri(x00, y00, u0, v0, x11, y11, u1, v1, x01, y01, u0, v1);
      }
    }
  }

  function sampleInvLUT(sx, sy, out) {
    const fx = clamp(sx * INV_W - 0.5, 0, INV_W - 1.001);
    const fy = clamp(sy * INV_H - 0.5, 0, INV_H - 1.001);
    const i0 = fx | 0, j0 = fy | 0;
    const tx = fx - i0, ty = fy - j0;
    const i1 = i0 + 1 < INV_W ? i0 + 1 : INV_W - 1;
    const j1 = j0 + 1 < INV_H ? j0 + 1 : INV_H - 1;
    const k00 = j0 * INV_W + i0, k10 = j0 * INV_W + i1;
    const k01 = j1 * INV_W + i0, k11 = j1 * INV_W + i1;
    out[0] = (invU[k00] * (1 - tx) + invU[k10] * tx) * (1 - ty) + (invU[k01] * (1 - tx) + invU[k11] * tx) * ty;
    out[1] = (invV[k00] * (1 - tx) + invV[k10] * tx) * (1 - ty) + (invV[k01] * (1 - tx) + invV[k11] * tx) * ty;
  }

  // Forward-encode source frame into exact 60-patch regular buffer (encW x encH)
  let encBufW = 0, encBufH = 0;
  let encPixels = null;

  function encodeFoveatedBuffer(srcPix, grid, encW, encH) {
    if (!encPixels || encBufW !== encW || encBufH !== encH) {
      encBufW = encW;
      encBufH = encH;
      encPixels = new Uint8ClampedArray(encW * encH * 4);
    }
    const src = srcPix.data.data;
    const sw = srcPix.data.width;
    const sh = srcPix.data.height;
    const { pts, cols, rows } = grid;
    const stride = cols + 1;

    // Each encoder pixel averages S×S taps spread over its own warped footprint: the
    // antialiasing the paper adapts to each pixel's source footprint. A single tap would
    // alias (jagged poles, crawling stripes) and make Ocula look noisier than the
    // area-averaged Uniform view it is compared with.
    const S = 3;
    const inv = 1 / (S * S);
    for (let oy = 0; oy < encH; oy++) {
      for (let ox = 0; ox < encW; ox++) {
        let ar = 0, ag = 0, ab = 0;
        for (let sy = 0; sy < S; sy++) {
          const v = ((oy + (sy + 0.5) / S) / encH) * rows;
          const r0 = Math.min(rows - 1, v | 0);
          const tv = v - r0;
          const rowA = r0 * stride;
          const rowB = (r0 + 1) * stride;
          for (let sx = 0; sx < S; sx++) {
            const u = ((ox + (sx + 0.5) / S) / encW) * cols;
            const c0 = Math.min(cols - 1, u | 0);
            const tu = u - c0;
            const i00 = (rowA + c0) * 2;
            const i10 = (rowA + c0 + 1) * 2;
            const i01 = (rowB + c0) * 2;
            const i11 = (rowB + c0 + 1) * 2;
            const sxNorm =
              (pts[i00] * (1 - tu) + pts[i10] * tu) * (1 - tv) +
              (pts[i01] * (1 - tu) + pts[i11] * tu) * tv;
            const syNorm =
              (pts[i00 + 1] * (1 - tu) + pts[i10 + 1] * tu) * (1 - tv) +
              (pts[i01 + 1] * (1 - tu) + pts[i11 + 1] * tu) * tv;
            const fx = clamp(sxNorm * (sw - 1), 0, sw - 1.001);
            const fy = clamp(syNorm * (sh - 1), 0, sh - 1.001);
            const x0 = fx | 0, y0 = fy | 0;
            const dx = fx - x0, dy = fy - y0;
            const idx00 = (y0 * sw + x0) * 4;
            const idx10 = idx00 + 4;
            const idx01 = idx00 + sw * 4;
            const idx11 = idx01 + 4;
            const w00 = (1 - dx) * (1 - dy);
            const w10 = dx * (1 - dy);
            const w01 = (1 - dx) * dy;
            const w11 = dx * dy;
            ar += src[idx00] * w00 + src[idx10] * w10 + src[idx01] * w01 + src[idx11] * w11;
            ag += src[idx00 + 1] * w00 + src[idx10 + 1] * w10 + src[idx01 + 1] * w01 + src[idx11 + 1] * w11;
            ab += src[idx00 + 2] * w00 + src[idx10 + 2] * w10 + src[idx01 + 2] * w01 + src[idx11 + 2] * w11;
          }
        }
        const di = (oy * encW + ox) * 4;
        encPixels[di] = ar * inv;
        encPixels[di + 1] = ag * inv;
        encPixels[di + 2] = ab * inv;
        encPixels[di + 3] = 255;
      }
    }
    return encPixels;
  }

  // Reusable ROI reconstruction canvas (Slide 80: crisp un-distorted resampled pixels!)
  const roiOff = document.createElement("canvas");
  const roiOffCtx = roiOff.getContext("2d");
  const uniOff = document.createElement("canvas");
  const uniOffCtx = uniOff.getContext("2d");

  // Render UN-DISTORTED Ocula Foveated Resampling in source-image space (ROI or full frame!)
  // Uses exact nearest-sample lookup into the real 60-patch Moser buffer so the effective
  // pixel density (sharp micro-pixels near gaze vs coarse blocks in periphery) is 100% honest
  // and completely free of misleading fisheye distortion!
  // Reused across calls: output pixels + per-column LUT coordinates (no per-frame allocation)
  let roiImg = null;
  let roiDst32 = null;
  let colK0 = new Int32Array(0);
  let colK1 = new Int32Array(0);
  let colT = new Float64Array(0);

  function drawFoveatedResampledRegion(ctx, srcPix, w, h, grid, encW, encH, roiBox) {
    if (!srcPix) return;
    const [rx, ry, rw, rh] = roiBox || [0, 0, 1, 1];
    encodeFoveatedBuffer(srcPix, grid, encW, encH);
    buildInverseLUT(grid);

    const outW = Math.min(w, 520);
    const outH = Math.min(h, Math.round(outW * (h / w)));
    if (roiOff.width !== outW || roiOff.height !== outH) {
      roiOff.width = outW;
      roiOff.height = outH;
    }
    if (!roiImg || roiImg.width !== outW || roiImg.height !== outH) {
      roiImg = roiOffCtx.createImageData(outW, outH);
      roiDst32 = new Uint32Array(roiImg.data.buffer);
    }
    if (colT.length < outW) {
      colK0 = new Int32Array(outW);
      colK1 = new Int32Array(outW);
      colT = new Float64Array(outW);
    }
    const dst32 = roiDst32;
    const enc32 = new Uint32Array(encPixels.buffer, 0, encW * encH); // RGBA words, alpha already 255

    // The inverse-LUT lookup is separable: column terms are shared by every row.
    // Same arithmetic as sampleInvLUT(), just hoisted, so the output is bit-identical.
    for (let x = 0; x < outW; x++) {
      const sx = rx + ((x + 0.5) / outW) * rw;
      const fx = clamp(sx * INV_W - 0.5, 0, INV_W - 1.001);
      const i0 = fx | 0;
      colK0[x] = i0;
      colK1[x] = i0 + 1 < INV_W ? i0 + 1 : INV_W - 1;
      colT[x] = fx - i0;
    }

    for (let y = 0; y < outH; y++) {
      const sy = ry + ((y + 0.5) / outH) * rh;
      const fy = clamp(sy * INV_H - 0.5, 0, INV_H - 1.001);
      const j0 = fy | 0;
      const ty = fy - j0;
      const j1 = j0 + 1 < INV_H ? j0 + 1 : INV_H - 1;
      const row0 = j0 * INV_W;
      const row1 = j1 * INV_W;
      const rowOut = y * outW;
      for (let x = 0; x < outW; x++) {
        const tx = colT[x];
        const k00 = row0 + colK0[x], k10 = row0 + colK1[x];
        const k01 = row1 + colK0[x], k11 = row1 + colK1[x];
        const u = (invU[k00] * (1 - tx) + invU[k10] * tx) * (1 - ty) + (invU[k01] * (1 - tx) + invU[k11] * tx) * ty;
        const v = (invV[k00] * (1 - tx) + invV[k10] * tx) * (1 - ty) + (invV[k01] * (1 - tx) + invV[k11] * tx) * ty;

        // Nearest-sample from the actual 60-patch regular buffer (exact Slide 80 clarity!)
        const ex = Math.min(encW - 1, Math.max(0, Math.floor(u * encW)));
        const ey = Math.min(encH - 1, Math.max(0, Math.floor(v * encH)));
        dst32[rowOut + x] = enc32[ey * encW + ex];
      }
    }

    roiOffCtx.putImageData(roiImg, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(roiOff, 0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
  }

  // Render MATCHED-BUDGET Uniform Resampling of the exact same un-distorted ROI region
  function drawUniformResampledRegion(ctx, img, w, h, encW, encH, roiBox) {
    if (!img || !img.complete || img.naturalWidth === 0) return;
    const [rx, ry, rw, rh] = roiBox || [0, 0, 1, 1];
    if (uniOff.width !== encW || uniOff.height !== encH) {
      uniOff.width = encW;
      uniOff.height = encH;
    }
    uniOffCtx.imageSmoothingEnabled = true;
    uniOffCtx.imageSmoothingQuality = "high";
    drawCoverImage(uniOffCtx, img, encW, encH);

    // Crop the exact ROI from the low-res Uniform 60-patch buffer with crisp nearest pixels
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      uniOff,
      rx * encW, ry * encH, rw * encW, rh * encH,
      0, 0, w, h
    );
    ctx.imageSmoothingEnabled = true;
  }

  // Draw the source frame + Moser sampling grid + paper-style foveal cross + ROI lens + gaze.
  // All sizes are CSS pixels multiplied by opts.unit (device pixels per CSS pixel).
  function drawSourceOverlay(ctx, img, w, h, grid, gx, gy, opts) {
    opts = opts || {};
    const u = opts.unit || 1;
    ctx.clearRect(0, 0, w, h);
    if (img && img.complete && img.naturalWidth > 0) {
      drawCoverImage(ctx, img, w, h);
    } else {
      ctx.fillStyle = "#eef0f4";
      ctx.fillRect(0, 0, w, h);
    }

    const { pts, cols, rows } = grid;
    const stride = cols + 1;
    const showGrid = opts.showGrid !== false;

    if (showGrid) {
      // Hairline white Moser grid
      ctx.save();
      ctx.lineWidth = 0.85 * u;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
      ctx.beginPath();
      for (let r = 0; r <= rows; r++) {
        for (let c = 0; c <= cols; c++) {
          const k = (r * stride + c) * 2;
          const x = pts[k] * w;
          const y = pts[k + 1] * h;
          if (c === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      for (let c = 0; c <= cols; c++) {
        for (let r = 0; r <= rows; r++) {
          const k = (r * stride + c) * 2;
          const x = pts[k] * w;
          const y = pts[k + 1] * h;
          if (r === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();

      // Translucent foveal cross (paper Fig. 1 / Fig. 5 visual language)
      drawFoveaCells(ctx, grid, w, h, gx, gy, {
        fill: opts.foveaFill == null ? 0.28 : opts.foveaFill,
        stroke: 0.8,
        lineWidth: 1.15 * u
      });

      // Sampling dots at patch centres
      ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const p00 = (r * stride + c) * 2;
          const p10 = (r * stride + c + 1) * 2;
          const p01 = ((r + 1) * stride + c) * 2;
          const p11 = ((r + 1) * stride + c + 1) * 2;
          const mx = 0.25 * (pts[p00] + pts[p10] + pts[p01] + pts[p11]) * w;
          const my = 0.25 * (pts[p00 + 1] + pts[p10 + 1] + pts[p01 + 1] + pts[p11 + 1]) * h;
          ctx.beginPath();
          ctx.arc(mx, my, 1.15 * u, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // ROI lens (the region compared on the right)
    if (opts.roiBox) {
      const [bx, by, bw, bh] = opts.roiBox;
      ctx.save();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
      ctx.lineWidth = 1.6 * u;
      ctx.shadowColor = "rgba(13, 24, 42, 0.35)";
      ctx.shadowBlur = 8 * u;
      ctx.beginPath();
      ctx.roundRect(bx * w, by * h, bw * w, bh * h, 7 * u);
      ctx.stroke();
      ctx.restore();
    }

    // Saccade from the previous gaze (hollow ring) to the current one
    if (opts.prevGaze) {
      const [px, py] = opts.prevGaze;
      const x1 = px * w, y1 = py * h;
      const x2 = gx * w, y2 = gy * h;
      const dist = Math.hypot(x2 - x1, y2 - y1);
      if (dist > 12 * u) {
        const nx = -(y2 - y1) / dist;
        const ny = (x2 - x1) / dist;
        const curve = Math.min(dist * 0.24, 42 * u) * (ny < 0 ? 1 : -1);
        const cx = (x1 + x2) * 0.5 + nx * curve;
        const cy = (y1 + y2) * 0.5 + ny * curve;

        ctx.save();
        ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
        ctx.lineWidth = 4.6 * u;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(cx, cy, x2, y2);
        ctx.stroke();

        ctx.strokeStyle = "#4180e7";
        ctx.lineWidth = 2.3 * u;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(cx, cy, x2, y2);
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#4180e7";
        ctx.lineWidth = 1.7 * u;
        ctx.beginPath();
        ctx.arc(x1, y1, 4.6 * u, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Teacher top target (pink, as in the paper; added after inference)
    if (opts.teacherTarget) {
      const tx = opts.teacherTarget[0] * w;
      const ty = opts.teacherTarget[1] * h;
      ctx.save();
      ctx.fillStyle = "#e0528c";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.8 * u;
      ctx.shadowColor = "rgba(224, 82, 140, 0.4)";
      ctx.shadowBlur = 6 * u;
      ctx.beginPath();
      ctx.arc(tx, ty, 5.6 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.stroke();
      ctx.restore();
    }

    drawGazeReticle(ctx, gx * w, gy * h, (opts.reticleScale || 1) * u);
  }

  // Gaze bullseye (sizes in CSS px × s)
  function drawGazeReticle(ctx, x, y, s) {
    ctx.save();
    ctx.shadowColor = "rgba(13, 24, 42, 0.3)";
    ctx.shadowBlur = 9 * s;
    ctx.shadowOffsetY = 1 * s;

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, 12.2 * s, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = "transparent";
    ctx.strokeStyle = "#2c6ee2";
    ctx.lineWidth = 2.3 * s;
    ctx.beginPath();
    ctx.arc(x, y, 9.1 * s, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#2c6ee2";
    ctx.beginPath();
    ctx.arc(x, y, 3.9 * s, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(x, y, 1.45 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawCoverImage(ctx, img, w, h) {
    const ir = img.naturalWidth / img.naturalHeight;
    const cr = w / h;
    let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
    if (ir > cr) {
      sw = img.naturalHeight * cr;
      sx = (img.naturalWidth - sw) * 0.5;
    } else {
      sh = img.naturalWidth / cr;
      sy = (img.naturalHeight - sh) * 0.5;
    }
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  }

  function getSourcePixels(img, workW, workH) {
    const off = document.createElement("canvas");
    off.width = workW;
    off.height = workH;
    const octx = off.getContext("2d", { willReadFrequently: true });
    drawCoverImage(octx, img, workW, workH);
    return {
      canvas: off,
      data: octx.getImageData(0, 0, workW, workH)
    };
  }

  return {
    solveMoserGrid,
    gridCoordOf,
    drawFoveaCells,
    drawGazeReticle,
    makeRoiBox,
    drawSourceOverlay,
    drawFoveatedResampledRegion,
    drawUniformResampledRegion,
    getSourcePixels
  };
})();
