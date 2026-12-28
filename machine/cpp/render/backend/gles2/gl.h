#ifndef BMSX_GLES2_GL_H
#define BMSX_GLES2_GL_H

// The OpenGL ES 2.0 API the backend draws with. Windows has no OpenGL ES library
// to link against: there the frontend's context supplies the functions.
#include <GLES2/gl2.h>

#if BMSX_GL_FROM_FRONTEND

#define BMSX_GL_FUNCTIONS(X) \
	X(glActiveTexture) X(glAttachShader) X(glBindAttribLocation) X(glBindBuffer) X(glBindFramebuffer) \
	X(glBindRenderbuffer) X(glBindTexture) X(glBlendColor) X(glBlendEquationSeparate) X(glBlendFuncSeparate) \
	X(glBufferData) X(glBufferSubData) X(glClear) X(glClearColor) X(glClearDepthf) X(glColorMask) X(glCompileShader) \
	X(glCopyTexSubImage2D) X(glCreateProgram) X(glCreateShader) X(glDeleteBuffers) X(glDeleteFramebuffers) \
	X(glDeleteProgram) X(glDeleteRenderbuffers) X(glDeleteShader) X(glDeleteTextures) X(glDepthMask) X(glDisable) \
	X(glDisableVertexAttribArray) X(glDrawArrays) X(glDrawElements) X(glEnable) X(glEnableVertexAttribArray) X(glFinish) \
	X(glFramebufferRenderbuffer) X(glFramebufferTexture2D) X(glGenBuffers) X(glGenFramebuffers) X(glGenRenderbuffers) \
	X(glGenTextures) X(glGetAttribLocation) X(glGetIntegerv) X(glGetProgramInfoLog) X(glGetProgramiv) \
	X(glGetShaderInfoLog) X(glGetShaderiv) X(glGetString) X(glGetUniformLocation) X(glIsEnabled) X(glLinkProgram) \
	X(glPixelStorei) X(glReadPixels) X(glRenderbufferStorage) X(glScissor) X(glShaderSource) X(glTexImage2D) \
	X(glTexParameteri) X(glTexSubImage2D) X(glUniform1f) X(glUniform1i) X(glUniform2f) X(glUniform2i) X(glUniform3f) X(glUniform3i) \
	X(glUniform4f) X(glUniform4i) X(glUniform4iv) X(glUseProgram) X(glVertexAttribPointer) X(glViewport)

namespace bmsx {

struct GLFunctions {
#define BMSX_GL_MEMBER(name) decltype(::name)* name;
	BMSX_GL_FUNCTIONS(BMSX_GL_MEMBER)
#undef BMSX_GL_MEMBER
};

extern GLFunctions gl;

} // namespace bmsx

#define glActiveTexture ::bmsx::gl.glActiveTexture
#define glAttachShader ::bmsx::gl.glAttachShader
#define glBindAttribLocation ::bmsx::gl.glBindAttribLocation
#define glBindBuffer ::bmsx::gl.glBindBuffer
#define glBindFramebuffer ::bmsx::gl.glBindFramebuffer
#define glBindRenderbuffer ::bmsx::gl.glBindRenderbuffer
#define glBindTexture ::bmsx::gl.glBindTexture
#define glBlendColor ::bmsx::gl.glBlendColor
#define glBlendEquationSeparate ::bmsx::gl.glBlendEquationSeparate
#define glBlendFuncSeparate ::bmsx::gl.glBlendFuncSeparate
#define glBufferData ::bmsx::gl.glBufferData
#define glBufferSubData ::bmsx::gl.glBufferSubData
#define glClear ::bmsx::gl.glClear
#define glClearColor ::bmsx::gl.glClearColor
#define glClearDepthf ::bmsx::gl.glClearDepthf
#define glColorMask ::bmsx::gl.glColorMask
#define glCompileShader ::bmsx::gl.glCompileShader
#define glCopyTexSubImage2D ::bmsx::gl.glCopyTexSubImage2D
#define glCreateProgram ::bmsx::gl.glCreateProgram
#define glCreateShader ::bmsx::gl.glCreateShader
#define glDeleteBuffers ::bmsx::gl.glDeleteBuffers
#define glDeleteFramebuffers ::bmsx::gl.glDeleteFramebuffers
#define glDeleteProgram ::bmsx::gl.glDeleteProgram
#define glDeleteRenderbuffers ::bmsx::gl.glDeleteRenderbuffers
#define glDeleteShader ::bmsx::gl.glDeleteShader
#define glDeleteTextures ::bmsx::gl.glDeleteTextures
#define glDepthMask ::bmsx::gl.glDepthMask
#define glDisable ::bmsx::gl.glDisable
#define glDisableVertexAttribArray ::bmsx::gl.glDisableVertexAttribArray
#define glDrawArrays ::bmsx::gl.glDrawArrays
#define glDrawElements ::bmsx::gl.glDrawElements
#define glEnable ::bmsx::gl.glEnable
#define glEnableVertexAttribArray ::bmsx::gl.glEnableVertexAttribArray
#define glFinish ::bmsx::gl.glFinish
#define glFramebufferRenderbuffer ::bmsx::gl.glFramebufferRenderbuffer
#define glFramebufferTexture2D ::bmsx::gl.glFramebufferTexture2D
#define glGenBuffers ::bmsx::gl.glGenBuffers
#define glGenFramebuffers ::bmsx::gl.glGenFramebuffers
#define glGenRenderbuffers ::bmsx::gl.glGenRenderbuffers
#define glGenTextures ::bmsx::gl.glGenTextures
#define glGetAttribLocation ::bmsx::gl.glGetAttribLocation
#define glGetIntegerv ::bmsx::gl.glGetIntegerv
#define glGetProgramInfoLog ::bmsx::gl.glGetProgramInfoLog
#define glGetProgramiv ::bmsx::gl.glGetProgramiv
#define glGetShaderInfoLog ::bmsx::gl.glGetShaderInfoLog
#define glGetShaderiv ::bmsx::gl.glGetShaderiv
#define glGetString ::bmsx::gl.glGetString
#define glGetUniformLocation ::bmsx::gl.glGetUniformLocation
#define glIsEnabled ::bmsx::gl.glIsEnabled
#define glLinkProgram ::bmsx::gl.glLinkProgram
#define glPixelStorei ::bmsx::gl.glPixelStorei
#define glReadPixels ::bmsx::gl.glReadPixels
#define glRenderbufferStorage ::bmsx::gl.glRenderbufferStorage
#define glScissor ::bmsx::gl.glScissor
#define glShaderSource ::bmsx::gl.glShaderSource
#define glTexImage2D ::bmsx::gl.glTexImage2D
#define glTexParameteri ::bmsx::gl.glTexParameteri
#define glTexSubImage2D ::bmsx::gl.glTexSubImage2D
#define glUniform1f ::bmsx::gl.glUniform1f
#define glUniform1i ::bmsx::gl.glUniform1i
#define glUniform2f ::bmsx::gl.glUniform2f
#define glUniform2i ::bmsx::gl.glUniform2i
#define glUniform3f ::bmsx::gl.glUniform3f
#define glUniform3i ::bmsx::gl.glUniform3i
#define glUniform4f ::bmsx::gl.glUniform4f
#define glUniform4i ::bmsx::gl.glUniform4i
#define glUniform4iv ::bmsx::gl.glUniform4iv
#define glUseProgram ::bmsx::gl.glUseProgram
#define glVertexAttribPointer ::bmsx::gl.glVertexAttribPointer
#define glViewport ::bmsx::gl.glViewport

#endif // BMSX_GL_FROM_FRONTEND

#endif // BMSX_GLES2_GL_H
