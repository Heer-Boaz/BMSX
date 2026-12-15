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

#include "spec/blua32/transcendental.h"
#include "common/float64.h"
#include <cmath>
#include <limits>

namespace bmsx {

double luaAcos(double x) {
  static const double
      one = 1.00000000000000000000e+00,
      pi = 3.14159265358979311600e+00,
      pio2_hi = 1.57079632679489655800e+00,
      pio2_lo = 6.12323399573676603587e-17,
      pS0 = 1.66666666666666657415e-01,
      pS1 = -3.25565818622400915405e-01,
      pS2 = 2.01212532134862925881e-01,
      pS3 = -4.00555345006794114027e-02,
      pS4 = 7.91534994289814532176e-04,
      pS5 = 3.47933107596021167570e-05,
      qS1 = -2.40339491173441421878e+00,
      qS2 = 2.02094576023350569471e+00,
      qS3 = -6.88283971605453293030e-01,
      qS4 = 7.70381505559019352791e-02;
  double z, p, q, r, w, s, c, df;
  int32_t hx, ix;
  hx = numberHighWord(x);
  ix = hx & 0x7FFFFFFF;
  if (ix >= 0x3FF00000) {
    uint32_t lx;
    lx = numberLowWord(x);
    if (((ix - 0x3FF00000) | lx) == 0) {
      if (hx > 0)
        return 0.0;
      else
        return pi + 2.0 * pio2_lo;
    }
    return std::numeric_limits<double>::quiet_NaN();
  }
  if (ix < 0x3FE00000) {
    if (ix <= 0x3C600000) return pio2_hi + pio2_lo;
    z = x * x;
    p = z * (pS0 + z * (pS1 + z * (pS2 + z * (pS3 + z * (pS4 + z * pS5)))));
    q = one + z * (qS1 + z * (qS2 + z * (qS3 + z * qS4)));
    r = p / q;
    return pio2_hi - (x - (pio2_lo - x * r));
  } else if (hx < 0) {
    z = (one + x) * 0.5;
    p = z * (pS0 + z * (pS1 + z * (pS2 + z * (pS3 + z * (pS4 + z * pS5)))));
    q = one + z * (qS1 + z * (qS2 + z * (qS3 + z * qS4)));
    s = std::sqrt(z);
    r = p / q;
    w = r * s - pio2_lo;
    return pi - 2.0 * (s + w);
  } else {
    z = (one - x) * 0.5;
    s = std::sqrt(z);
    df = s;
    df = numberWithLowWord(df, 0);
    c = (z - df * df) / (s + df);
    p = z * (pS0 + z * (pS1 + z * (pS2 + z * (pS3 + z * (pS4 + z * pS5)))));
    q = one + z * (qS1 + z * (qS2 + z * (qS3 + z * qS4)));
    r = p / q;
    w = r * s + c;
    return 2.0 * (df + w);
  }
}

double luaAsin(double x) {
  static const double
      one = 1.00000000000000000000e+00,
      huge = 1.000e+300,
      pio2_hi = 1.57079632679489655800e+00,
      pio2_lo = 6.12323399573676603587e-17,
      pio4_hi = 7.85398163397448278999e-01,
      pS0 = 1.66666666666666657415e-01,
      pS1 = -3.25565818622400915405e-01,
      pS2 = 2.01212532134862925881e-01,
      pS3 = -4.00555345006794114027e-02,
      pS4 = 7.91534994289814532176e-04,
      pS5 = 3.47933107596021167570e-05,
      qS1 = -2.40339491173441421878e+00,
      qS2 = 2.02094576023350569471e+00,
      qS3 = -6.88283971605453293030e-01,
      qS4 = 7.70381505559019352791e-02;
  double t, w, p, q, c, r, s;
  int32_t hx, ix;
  t = 0;
  hx = numberHighWord(x);
  ix = hx & 0x7FFFFFFF;
  if (ix >= 0x3FF00000) {
    uint32_t lx;
    lx = numberLowWord(x);
    if (((ix - 0x3FF00000) | lx) == 0) {
      return x * pio2_hi + x * pio2_lo;
    }
    return std::numeric_limits<double>::quiet_NaN();
  } else if (ix < 0x3FE00000) {
    if (ix < 0x3E400000) {
      if (huge + x > one) return x;
    } else {
      t = x * x;
    }
    p = t * (pS0 + t * (pS1 + t * (pS2 + t * (pS3 + t * (pS4 + t * pS5)))));
    q = one + t * (qS1 + t * (qS2 + t * (qS3 + t * qS4)));
    w = p / q;
    return x + x * w;
  }
  w = one - std::fabs(x);
  t = w * 0.5;
  p = t * (pS0 + t * (pS1 + t * (pS2 + t * (pS3 + t * (pS4 + t * pS5)))));
  q = one + t * (qS1 + t * (qS2 + t * (qS3 + t * qS4)));
  s = std::sqrt(t);
  if (ix >= 0x3FEF3333) {
    w = p / q;
    t = pio2_hi - (2.0 * (s + s * w) - pio2_lo);
  } else {
    w = s;
    w = numberWithLowWord(w, 0);
    c = (t - w * w) / (s + w);
    r = p / q;
    p = 2.0 * s * r - (pio2_lo - 2.0 * c);
    q = pio4_hi - 2.0 * w;
    t = pio4_hi - (p - q);
  }
  if (hx > 0)
    return t;
  else
    return -t;
}

double luaAtan(double x) {
  static const double atanhi[] = {
      4.63647609000806093515e-01,
      7.85398163397448278999e-01,
      9.82793723247329054082e-01,
      1.57079632679489655800e+00,
  };
  static const double atanlo[] = {
      2.26987774529616870924e-17,
      3.06161699786838301793e-17,
      1.39033110312309984516e-17,
      6.12323399573676603587e-17,
  };
  static const double aT[] = {
      3.33333333333329318027e-01,
      -1.99999999998764832476e-01,
      1.42857142725034663711e-01,
      -1.11111104054623557880e-01,
      9.09088713343650656196e-02,
      -7.69187620504482999495e-02,
      6.66107313738753120669e-02,
      -5.83357013379057348645e-02,
      4.97687799461593236017e-02,
      -3.65315727442169155270e-02,
      1.62858201153657823623e-02,
  };
  static const double one = 1.0, huge = 1.0e300;
  double w, s1, s2, z;
  int32_t ix, hx, id;
  hx = numberHighWord(x);
  ix = hx & 0x7FFFFFFF;
  if (ix >= 0x44100000) {
    uint32_t low;
    low = numberLowWord(x);
    if (ix > 0x7FF00000 || (ix == 0x7FF00000 && (low != 0)))
      return x + x;
    if (hx > 0)
      return atanhi[3] + atanlo[3];
    else
      return -atanhi[3] - atanlo[3];
  }
  if (ix < 0x3FDC0000) {
    if (ix < 0x3E400000) {
      if (huge + x > one) return x;
    }
    id = -1;
  } else {
    x = std::fabs(x);
    if (ix < 0x3FF30000) {
      if (ix < 0x3FE60000) {
        id = 0;
        x = (2.0 * x - one) / (2.0 + x);
      } else {
        id = 1;
        x = (x - one) / (x + one);
      }
    } else {
      if (ix < 0x40038000) {
        id = 2;
        x = (x - 1.5) / (one + 1.5 * x);
      } else {
        id = 3;
        x = -1.0 / x;
      }
    }
  }
  z = x * x;
  w = z * z;
  s1 = z * (aT[0] +
            w * (aT[2] + w * (aT[4] + w * (aT[6] + w * (aT[8] + w * aT[10])))));
  s2 = w * (aT[1] + w * (aT[3] + w * (aT[5] + w * (aT[7] + w * aT[9]))));
  if (id < 0) {
    return x - x * (s1 + s2);
  } else {
    z = atanhi[id] - ((x * (s1 + s2) - atanlo[id]) - x);
    return (hx < 0) ? -z : z;
  }
}

double luaAtan2(double y, double x) {
  static const double tiny = 1.0e-300;
  static const double
      zero = 0.0,
      pi_o_4 = 7.8539816339744827900E-01,
      pi_o_2 = 1.5707963267948965580E+00,
      pi = 3.1415926535897931160E+00;
  static const double pi_lo =
      1.2246467991473531772E-16;
  double z;
  int32_t k, m, hx, hy, ix, iy;
  uint32_t lx, ly;
  hx = numberHighWord(x);
  lx = numberLowWord(x);
  ix = hx & 0x7FFFFFFF;
  hy = numberHighWord(y);
  ly = numberLowWord(y);
  iy = hy & 0x7FFFFFFF;
  if (((ix | ((lx | (0u - lx)) >> 31)) > 0x7FF00000) ||
      ((iy | ((ly | (0u - ly)) >> 31)) > 0x7FF00000)) {
    return x + y;
  }
  if (((hx ^ 0x3FF00000) | lx) == 0) {
    return luaAtan(y);
  }
  m = ((hy >> 31) & 1) | ((hx >> 30) & 2);
  if ((iy | ly) == 0) {
    switch (m) {
      case 0:
      case 1:
        return y;
      case 2:
        return pi + tiny;
      case 3:
        return -pi - tiny;
    }
  }
  if ((ix | lx) == 0) return (hy < 0) ? -pi_o_2 - tiny : pi_o_2 + tiny;
  if (ix == 0x7FF00000) {
    if (iy == 0x7FF00000) {
      switch (m) {
        case 0:
          return pi_o_4 + tiny;
        case 1:
          return -pi_o_4 - tiny;
        case 2:
          return 3.0 * pi_o_4 + tiny;
        case 3:
          return -3.0 * pi_o_4 - tiny;
      }
    } else {
      switch (m) {
        case 0:
          return zero;
        case 1:
          return -zero;
        case 2:
          return pi + tiny;
        case 3:
          return -pi - tiny;
      }
    }
  }
  if (iy == 0x7FF00000) return (hy < 0) ? -pi_o_2 - tiny : pi_o_2 + tiny;
  k = (iy - ix) >> 20;
  if (k > 60) {
    z = pi_o_2 + 0.5 * pi_lo;
    m &= 1;
  } else if (hx < 0 && k < -60) {
    z = 0.0;
  } else {
    z = luaAtan(std::fabs(y / x));
  }
  switch (m) {
    case 0:
      return z;
    case 1:
      return -z;
    case 2:
      return pi - (z - pi_lo);
    default:
      return (z - pi_lo) - pi;
  }
}

} // namespace bmsx
