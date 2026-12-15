// The following is adapted from fdlibm (http://www.netlib.org/fdlibm).
//
// ====================================================
// Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
//
// Developed at SunSoft, a Sun Microsystems, Inc. business.
// Permission to use, copy, modify, and distribute this
// software is freely granted, provided that this notice
// is preserved.
// ====================================================
//
// The original source code covered by the above license above has been
// modified significantly by Google Inc.
// Copyright 2016 the V8 project authors. All rights reserved.

// Adapted from V8 12.4.254 src/base/ieee754.cc. See third_party/fdlibm/LICENSE.
// Evaluate the same operations in TS and C++; round at the binary32 boundary.

import { numberHighWord, numberLowWord, numberWithHighWord, numberWithLowWord } from '../../common/float64';

// Private scratch, as in common/float64. No calls out of the reduction.
const iq = new Int32Array(20);
const fq = new Float64Array(20);
const q = new Float64Array(20);
const y = new Float64Array(2);

const PIo2 = [
      1.57079625129699707031e+00,
      7.54978941586159635335e-08,
      5.39030252995776476554e-15,
      3.28200341580791294123e-22,
      1.27065575308067607349e-29,
      1.22933308981111328932e-36,
      2.73370053816464559624e-44,
      2.16741683877804819444e-51,
];
const two_over_pi = [
      0xA2F983, 0x6E4E44, 0x1529FC, 0x2757D1, 0xF534DD, 0xC0DB62, 0x95993C,
      0x439041, 0xFE5163, 0xABDEBB, 0xC561B7, 0x246E3A, 0x424DD2, 0xE00649,
      0x2EEA09, 0xD1921C, 0xFE1DEB, 0x1CB129, 0xA73EE8, 0x8235F5, 0x2EBB44,
      0x84E99C, 0x7026B4, 0x5F7E41, 0x3991D6, 0x398353, 0x39F49C, 0x845F8B,
      0xBDF928, 0x3B1FF8, 0x97FFDE, 0x05980F, 0xEF2F11, 0x8B5A0A, 0x6D1F6D,
      0x367ECF, 0x27CB09, 0xB74F46, 0x3F669E, 0x5FEA2D, 0x7527BA, 0xC7EBE5,
      0xF17B3D, 0x0739F7, 0x8A5292, 0xEA6BFB, 0x5FB11F, 0x8D5D08, 0x560330,
      0x46FC7B, 0x6BABF0, 0xCFBC20, 0x9AF436, 0x1DA9E3, 0x91615E, 0xE61B08,
      0x659985, 0x5F14A0, 0x68408D, 0xFFD880, 0x4D7327, 0x310606, 0x1556CA,
      0x73A8C9, 0x60E27B, 0xC08C6B,
];
const npio2_hw = [
      0x3FF921FB, 0x400921FB, 0x4012D97C, 0x401921FB, 0x401F6A7A, 0x4022D97C,
      0x4025FDBB, 0x402921FB, 0x402C463A, 0x402F6A7A, 0x4031475C, 0x4032D97C,
      0x40346B9C, 0x4035FDBB, 0x40378FDB, 0x403921FB, 0x403AB41B, 0x403C463A,
      0x403DD85A, 0x403F6A7A, 0x40407E4C, 0x4041475C, 0x4042106C, 0x4042D97C,
      0x4043A28C, 0x40446B9C, 0x404534AC, 0x4045FDBB, 0x4046C6CB, 0x40478FDB,
      0x404858EB, 0x404921FB,
];
const T = [
      3.33333333333334091986e-01,
      1.33333333333201242699e-01,
      5.39682539762260521377e-02,
      2.18694882948595424599e-02,
      8.86323982359930005737e-03,
      3.59207910759131235356e-03,
      1.45620945432529025516e-03,
      5.88041240820264096874e-04,
      2.46463134818469906812e-04,
      7.81794442939557092300e-05,
      7.14072491382608190305e-05,
      -1.85586374855275456654e-05,
      2.59073051863633712884e-05,
];

// A binary32 significand occupies just one 24-bit limb (nx = 1).
// Only precision 2 is requested: the reduced angle is returned in two parts.
function kernel_rem_pio2(x: number, y: Float64Array, e0: number, ipio2: readonly number[]): number {
  const
      zero = 0.0,
      one = 1.0,
      two24 = 1.67772160000000000000e+07,
      twon24 = 5.96046447753906250000e-08;
  let jz, jv, carry, n, i, j, k, q0, ih;
  let z, fw;
  const jk = 4;
  jv = ((e0 - 3) / 24) | 0;
  if (jv < 0) jv = 0;
  q0 = e0 - 24 * (jv + 1);
  for (i = 0; i <= jk; i++) q[i] = x * ipio2[jv + i];
  jz = jk;
  for (;;) {
    for (i = 0, j = jz, z = q[jz]; j > 0; i++, j--) {
      fw = ((twon24 * z) | 0);
      iq[i] = ((z - two24 * fw) | 0);
      z = q[j - 1] + fw;
    }
    z = z * numberWithHighWord(0, (1023 + q0) << 20);
    z -= 8.0 * Math.trunc(z * 0.125);
    n = (z | 0);
    z -= n;
    ih = 0;
    if (q0 > 0) {
      i = (iq[jz - 1] >> (24 - q0));
      n += i;
      iq[jz - 1] -= i << (24 - q0);
      ih = iq[jz - 1] >> (23 - q0);
    } else if (q0 === 0) {
      ih = iq[jz - 1] >> 23;
    } else if (z >= 0.5) {
      ih = 2;
    }
    if (ih > 0) {
      n += 1;
      carry = 0;
      for (i = 0; i < jz; i++) {
        j = iq[i];
        if (carry === 0) {
          if (j !== 0) {
            carry = 1;
            iq[i] = 0x1000000 - j;
          }
        } else {
          iq[i] = 0xFFFFFF - j;
        }
      }
      if (q0 > 0) {
        switch (q0) {
          case 1:
            iq[jz - 1] &= 0x7FFFFF;
            break;
          case 2:
            iq[jz - 1] &= 0x3FFFFF;
            break;
        }
      }
      if (ih === 2) {
        z = one - z;
        if (carry !== 0) z -= numberWithHighWord(0, (1023 + q0) << 20);
      }
    }
    if (z === zero) {
      j = 0;
      for (i = jz - 1; i >= jk; i--) j |= iq[i];
      if (j === 0) {
        for (k = 1; jk >= k && iq[jk - k] === 0; k++) {
        }
        for (i = jz + 1; i <= jz + k; i++) q[i] = x * ipio2[jv + i];
        jz += k;
        continue;
      }
    }
    break;
  }
  if (z === 0.0) {
    jz -= 1;
    q0 -= 24;
    while (iq[jz] === 0) {
      jz--;
      q0 -= 24;
    }
  } else {
    z = z * numberWithHighWord(0, (1023 - q0) << 20);
    if (z >= two24) {
      fw = ((twon24 * z) | 0);
      iq[jz] = z - two24 * fw;
      jz += 1;
      q0 += 24;
      iq[jz] = fw;
    } else {
      iq[jz] = z;
    }
  }
  fw = numberWithHighWord(0, (1023 + q0) << 20);
  for (i = jz; i >= 0; i--) {
    q[i] = fw * iq[i];
    fw *= twon24;
  }
  i = jz;
  do {
    for (fw = 0.0, k = 0; k <= jk && k <= jz - i; k++) fw += PIo2[k] * q[i + k];
    fq[jz - i] = fw;
  } while (--i >= 0);
  fw = 0.0;
  for (i = jz; i >= 0; i--) fw += fq[i];
  y[0] = (ih === 0) ? fw : -fw;
  fw = fq[0] - fw;
  for (i = 1; i <= jz; i++) fw += fq[i];
  y[1] = (ih === 0) ? fw : -fw;
  return n & 7;
}

function rem_pio2(x: number, y: Float64Array): number {
  const
      half = 5.00000000000000000000e-01,
      invpio2 = 6.36619772367581382433e-01,
      pio2_1 = 1.57079632673412561417e+00,
      pio2_1t = 6.07710050650619224932e-11,
      pio2_2 = 6.07710050630396597660e-11,
      pio2_2t = 2.02226624879595063154e-21,
      pio2_3 = 2.02226624871116645580e-21,
      pio2_3t = 8.47842766036889956997e-32;
  let z, w, t, r, fn;
  let e0, i, j, n, ix, hx;
  hx = numberHighWord(x);
  ix = hx & 0x7FFFFFFF;
  if (ix <= 0x3FE921FB) {
    y[0] = x;
    y[1] = 0;
    return 0;
  }
  if (ix < 0x4002D97C) {
    if (hx > 0) {
      z = x - pio2_1;
      if (ix !== 0x3FF921FB) {
        y[0] = z - pio2_1t;
        y[1] = (z - y[0]) - pio2_1t;
      } else {
        z -= pio2_2;
        y[0] = z - pio2_2t;
        y[1] = (z - y[0]) - pio2_2t;
      }
      return 1;
    } else {
      z = x + pio2_1;
      if (ix !== 0x3FF921FB) {
        y[0] = z + pio2_1t;
        y[1] = (z - y[0]) + pio2_1t;
      } else {
        z += pio2_2;
        y[0] = z + pio2_2t;
        y[1] = (z - y[0]) + pio2_2t;
      }
      return -1;
    }
  }
  if (ix <= 0x413921FB) {
    t = Math.abs(x);
    n = ((t * invpio2 + half) | 0);
    fn = n;
    r = t - fn * pio2_1;
    w = fn * pio2_1t;
    if (n < 32 && ix !== npio2_hw[n - 1]) {
      y[0] = r - w;
    } else {
      let high;
      j = ix >> 20;
      y[0] = r - w;
      high = numberHighWord(y[0]);
      i = j - ((high >> 20) & 0x7FF);
      if (i > 16) {
        t = r;
        w = fn * pio2_2;
        r = t - w;
        w = fn * pio2_2t - ((t - r) - w);
        y[0] = r - w;
        high = numberHighWord(y[0]);
        i = j - ((high >> 20) & 0x7FF);
        if (i > 49) {
          t = r;
          w = fn * pio2_3;
          r = t - w;
          w = fn * pio2_3t - ((t - r) - w);
          y[0] = r - w;
        }
      }
    }
    y[1] = (r - y[0]) - w;
    if (hx < 0) {
      y[0] = -y[0];
      y[1] = -y[1];
      return -n;
    } else {
      return n;
    }
  }
  if (ix >= 0x7FF00000) {
    y[0] = y[1] = x - x;
    return 0;
  }
  e0 = (ix >> 20) - 1046;
  z = numberWithHighWord(x, ix - e0 * 0x100000);
  n = kernel_rem_pio2(z, y, e0, two_over_pi);
  if (hx < 0) {
    y[0] = -y[0];
    y[1] = -y[1];
    return -n;
  }
  return n;
}

function kernel_cos(x: number, y: number): number {
  const
      one = 1.00000000000000000000e+00,
      C1 = 4.16666666666666019037e-02,
      C2 = -1.38888888888741095749e-03,
      C3 = 2.48015872894767294178e-05,
      C4 = -2.75573143513906633035e-07,
      C5 = 2.08757232129817482790e-09,
      C6 = -1.13596475577881948265e-11;
  let a, iz, z, r, qx;
  let ix;
  ix = numberHighWord(x);
  ix &= 0x7FFFFFFF;
  if (ix < 0x3E400000) {
    if ((x | 0) === 0) return one;
  }
  z = x * x;
  r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  if (ix < 0x3FD33333) {
    return one - (0.5 * z - (z * r - x * y));
  } else {
    if (ix > 0x3FE90000) {
      qx = 0.28125;
    } else {
      qx = numberWithHighWord(0, ix - 0x00200000);
    }
    iz = 0.5 * z - qx;
    a = one - qx;
    return a - (iz - (z * r - x * y));
  }
}

function kernel_sin(x: number, y: number, iy: number): number {
  const
      half = 5.00000000000000000000e-01,
      S1 = -1.66666666666666324348e-01,
      S2 = 8.33333333332248946124e-03,
      S3 = -1.98412698298579493134e-04,
      S4 = 2.75573137070700676789e-06,
      S5 = -2.50507602534068634195e-08,
      S6 = 1.58969099521155010221e-10;
  let z, r, v;
  let ix;
  ix = numberHighWord(x);
  ix &= 0x7FFFFFFF;
  if (ix < 0x3E400000) {
    if ((x | 0) === 0) return x;
  }
  z = x * x;
  v = z * x;
  r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  if (iy === 0) {
    return x + v * (S1 + z * r);
  } else {
    return x - ((z * (half * y - v * r) - y) - v * S1);
  }
}

function kernel_tan(x: number, y: number, iy: number): number {
  const one = 1.0, pio4 = 7.85398163397448278999e-01, pio4lo = 3.06161699786838301793e-17;
  let z, r, v, w, s;
  let ix, hx;
  hx = numberHighWord(x);
  ix = hx & 0x7FFFFFFF;
  if (ix < 0x3E300000) {
    if ((x | 0) === 0) {
      let low;
      low = numberLowWord(x);
      if (((ix | low) | (iy + 1)) === 0) {
        return one / Math.abs(x);
      } else {
        if (iy === 1) {
          return x;
        } else {
          let a, t;
          z = w = x + y;
          z = numberWithLowWord(z, 0);
          v = y - (z - x);
          t = a = -one / w;
          t = numberWithLowWord(t, 0);
          s = one + t * z;
          return t + a * (s + t * v);
        }
      }
    }
  }
  if (ix >= 0x3FE59428) {
    if (hx < 0) {
      x = -x;
      y = -y;
    }
    z = pio4 - x;
    w = pio4lo - y;
    x = z + w;
    y = 0.0;
  }
  z = x * x;
  w = z * z;
  r = T[1] + w * (T[3] + w * (T[5] + w * (T[7] + w * (T[9] + w * T[11]))));
  v = z *
      (T[2] + w * (T[4] + w * (T[6] + w * (T[8] + w * (T[10] + w * T[12])))));
  s = z * x;
  r = y + z * (s * (r + v) + y);
  r += T[0] * s;
  w = x + r;
  if (ix >= 0x3FE59428) {
    v = iy;
    return (1 - ((hx >> 30) & 2)) * (v - 2.0 * (x - (w * w / (w + v) - r)));
  }
  if (iy === 1) {
    return w;
  } else {
    let a, t;
    z = w;
    z = numberWithLowWord(z, 0);
    v = r - (z - x);
    t = a = -1.0 / w;
    t = numberWithLowWord(t, 0);
    s = 1.0 + t * z;
    return t + a * (s + t * v);
  }
}

export function luaCos(x: number): number {
  const z = 0.0;
  let n, ix;
  ix = numberHighWord(x);
  ix &= 0x7FFFFFFF;
  if (ix <= 0x3FE921FB) {
    return kernel_cos(x, z);
  } else if (ix >= 0x7FF00000) {
    return x - x;
  } else {
    n = rem_pio2(x, y);
    switch (n & 3) {
      case 0:
        return kernel_cos(y[0], y[1]);
      case 1:
        return -kernel_sin(y[0], y[1], 1);
      case 2:
        return -kernel_cos(y[0], y[1]);
      default:
        return kernel_sin(y[0], y[1], 1);
    }
  }
}

export function luaSin(x: number): number {
  const z = 0.0;
  let n, ix;
  ix = numberHighWord(x);
  ix &= 0x7FFFFFFF;
  if (ix <= 0x3FE921FB) {
    return kernel_sin(x, z, 0);
  } else if (ix >= 0x7FF00000) {
    return x - x;
  } else {
    n = rem_pio2(x, y);
    switch (n & 3) {
      case 0:
        return kernel_sin(y[0], y[1], 1);
      case 1:
        return kernel_cos(y[0], y[1]);
      case 2:
        return -kernel_sin(y[0], y[1], 1);
      default:
        return -kernel_cos(y[0], y[1]);
    }
  }
}

export function luaTan(x: number): number {
  const z = 0.0;
  let n, ix;
  ix = numberHighWord(x);
  ix &= 0x7FFFFFFF;
  if (ix <= 0x3FE921FB) {
    return kernel_tan(x, z, 1);
  } else if (ix >= 0x7FF00000) {
    return x - x;
  } else {
    n = rem_pio2(x, y);
    return kernel_tan(y[0], y[1], 1 - ((n & 1) << 1));
  }
}
