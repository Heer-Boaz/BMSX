#pragma once

namespace bmsx {

// Inputs are promoted from binary32. The library rounds only the result.
double luaSin(double x);
double luaCos(double x);
double luaTan(double x);
double luaAsin(double x);
double luaAcos(double x);
double luaAtan(double x);
double luaAtan2(double y, double x);
double luaExp(double x);
double luaLog(double x);
double luaLog2(double x);
double luaLog10(double x);

} // namespace bmsx
