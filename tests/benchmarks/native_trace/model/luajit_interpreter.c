/* Diagnostic driver; no hooks in the ordinary LuaJIT bytecode dispatch. */
#include "lj_dispatch.h"
#include "lauxlib.h"
#include "lualib.h"
#include "luajit.h"
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>

void bmsx_model_begin(uint64_t, uint64_t);
void bmsx_model_end(uint64_t, uint64_t);

int main(int argc, char **argv) {
  if (argc != 4) { fprintf(stderr, "usage: interpreter SOURCE OUTPUT WARMUPS\n"); return 2; }
  lua_State *L = luaL_newstate();
  luaL_openlibs(L);
  if (!luaJIT_setmode(L, 0, LUAJIT_MODE_ENGINE | LUAJIT_MODE_OFF)) return 1;
  if (luaL_loadfile(L, argv[1]) || lua_pcall(L, 0, 1, 0)) { fprintf(stderr, "%s\n", lua_tostring(L, -1)); return 1; }
  const int warmups = atoi(argv[3]);
  if (warmups < 1) return 2;
  double expected = 0;
  for (int i=0; i<warmups; ++i) {
    lua_pushvalue(L, 1);
    if (lua_pcall(L, 0, 1, 0)) { fprintf(stderr, "%s\n", lua_tostring(L, -1)); return 1; }
    if (lua_type(L, -1) != LUA_TNUMBER) return 1;
    double v = lua_tonumber(L, -1);
    if (i && expected != v) return 1;
    expected = v; lua_pop(L, 1);
  }
  lua_pushvalue(L, 1);
  bmsx_model_begin(0,0);
  int rc = lua_pcall(L, 0, 1, 0);
  bmsx_model_end(0,0);
  if (rc || lua_type(L, -1) != LUA_TNUMBER || lua_tonumber(L,-1) != expected) return 1;
  FILE *out = fopen(argv[2], "w");
  if (!out) return 2;
  fprintf(out, "{\"checksum\":%.17g,\"warmups\":%d,\"dispatch\":%" PRIuPTR ",\"length\":%u}\n",
    expected, warmups, (uintptr_t)L2GG(L)->dispatch, (unsigned)GG_LEN_DDISP);
  fclose(out); lua_close(L); return 0;
}
