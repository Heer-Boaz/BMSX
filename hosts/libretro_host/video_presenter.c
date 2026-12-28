#include "video_presenter.h"

#include <GLES2/gl2.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "host_fatal.h"
#include "host_control.h"
#include "input_timeline.h"
#include "screenshot.h"
#include "software_frame_blitter.h"
#include "video_pixels.h"
#ifdef BMSX_LIBRETRO_HOST_SNESMINI
#include "snesmini/scanout.h"
#endif

#ifndef GL_APIENTRYP
#define GL_APIENTRYP GL_APIENTRY *
#endif

enum {
	kMessageMaxText = 256,
	kMessageMaxLines = 4,
	kMessageMaxLine = 96,
};

typedef struct VideoMessage {
	char text[kMessageMaxText];
	char lines[kMessageMaxLines][kMessageMaxLine];
	int line_count;
	unsigned frames_left;
	bool dirty;
	bool gl_dirty;
	bool vertex_buffer_dirty;
	uint8_t* surface;
	int surface_width;
	int surface_height;
	int surface_stride;
	int x;
	int y;
	GLuint texture;
	GLuint vertex_buffer;
	int texture_width;
	int texture_height;
} VideoMessage;

typedef struct VideoPresenter {
	BmsxVideoSurface* surface;
	BmsxFrameTimingState* frame_timing;
	struct retro_hw_render_callback hw_render;
	bool uses_hw_render;
	bool core_context_pending_reset;
	unsigned render_target_width;
	unsigned render_target_height;
	unsigned source_width;
	unsigned source_height;
	float geometry_aspect;
	bool render_target_dirty;
	int destination_x;
	int destination_y;
	int destination_width;
	int destination_height;
	unsigned integer_scale;
	bool layout_dirty;
	bool drop_presentation;
	bool presented_frame;
	double target_fps;
	uint8_t* software_row;
	size_t software_row_capacity;
	uint8_t* capture_pixels;
	size_t capture_pixel_capacity;
	GLuint hw_framebuffer;
	GLuint hw_texture;
	unsigned hw_texture_width;
	unsigned hw_texture_height;
	GLuint blit_program;
	GLuint blit_vertex_buffer;
	GLint blit_position_attribute;
	GLint blit_texcoord_attribute;
	GLint blit_texture_uniform;
	GLint blit_flip_uniform;
#ifdef BMSX_LIBRETRO_HOST_SNESMINI
	// The core renders straight into the buffer the display engine scans out.
	unsigned scanout_width;
	unsigned scanout_height;
	unsigned scanout_buffer;
	bool scanout_has_frame;
	GLuint scanout_textures[SNESMINI_SCANOUT_BUFFERS];
	GLuint scanout_framebuffers[SNESMINI_SCANOUT_BUFFERS];
#endif
	VideoMessage message;
} VideoPresenter;

typedef struct OverlayGlyph {
	char character;
	uint8_t rows[7];
} OverlayGlyph;

typedef void (GL_APIENTRYP PFNGLACTIVETEXTUREPROC)(GLenum texture);
typedef void (GL_APIENTRYP PFNGLATTACHSHADERPROC)(GLuint program, GLuint shader);
typedef void (GL_APIENTRYP PFNGLBINDBUFFERPROC)(GLenum target, GLuint buffer);
typedef void (GL_APIENTRYP PFNGLBINDFRAMEBUFFERPROC)(GLenum target, GLuint framebuffer);
typedef void (GL_APIENTRYP PFNGLBINDTEXTUREPROC)(GLenum target, GLuint texture);
typedef void (GL_APIENTRYP PFNGLBUFFERDATAPROC)(GLenum target, GLsizeiptr size, const void* data, GLenum usage);
typedef void (GL_APIENTRYP PFNGLCLEARPROC)(GLbitfield mask);
typedef void (GL_APIENTRYP PFNGLCLEARCOLORPROC)(GLfloat red, GLfloat green, GLfloat blue, GLfloat alpha);
typedef void (GL_APIENTRYP PFNGLCOMPILESHADERPROC)(GLuint shader);
typedef GLuint (GL_APIENTRYP PFNGLCREATEPROGRAMPROC)(void);
typedef GLuint (GL_APIENTRYP PFNGLCREATESHADERPROC)(GLenum type);
typedef void (GL_APIENTRYP PFNGLDELETEBUFFERSPROC)(GLsizei count, const GLuint* buffers);
typedef void (GL_APIENTRYP PFNGLDELETEFRAMEBUFFERSPROC)(GLsizei count, const GLuint* framebuffers);
typedef void (GL_APIENTRYP PFNGLDELETEPROGRAMPROC)(GLuint program);
typedef void (GL_APIENTRYP PFNGLDELETESHADERPROC)(GLuint shader);
typedef void (GL_APIENTRYP PFNGLDELETETEXTURESPROC)(GLsizei count, const GLuint* textures);
typedef void (GL_APIENTRYP PFNGLDISABLEPROC)(GLenum capability);
typedef void (GL_APIENTRYP PFNGLENABLEPROC)(GLenum capability);
typedef void (GL_APIENTRYP PFNGLBLENDFUNCPROC)(GLenum source, GLenum destination);
typedef void (GL_APIENTRYP PFNGLDRAWARRAYSPROC)(GLenum mode, GLint first, GLsizei count);
typedef void (GL_APIENTRYP PFNGLENABLEVERTEXATTRIBARRAYPROC)(GLuint index);
typedef void (GL_APIENTRYP PFNGLFRAMEBUFFERTEXTURE2DPROC)(GLenum target, GLenum attachment, GLenum texture_target, GLuint texture, GLint level);
typedef void (GL_APIENTRYP PFNGLGENBUFFERSPROC)(GLsizei count, GLuint* buffers);
typedef void (GL_APIENTRYP PFNGLGENFRAMEBUFFERSPROC)(GLsizei count, GLuint* framebuffers);
typedef void (GL_APIENTRYP PFNGLGENTEXTURESPROC)(GLsizei count, GLuint* textures);
typedef GLint (GL_APIENTRYP PFNGLGETATTRIBLOCATIONPROC)(GLuint program, const GLchar* name);
typedef void (GL_APIENTRYP PFNGLGETPROGRAMINFOLOGPROC)(GLuint program, GLsizei buffer_size, GLsizei* length, GLchar* log);
typedef void (GL_APIENTRYP PFNGLGETPROGRAMIVPROC)(GLuint program, GLenum parameter, GLint* value);
typedef void (GL_APIENTRYP PFNGLGETSHADERINFOLOGPROC)(GLuint shader, GLsizei buffer_size, GLsizei* length, GLchar* log);
typedef void (GL_APIENTRYP PFNGLGETSHADERIVPROC)(GLuint shader, GLenum parameter, GLint* value);
typedef GLint (GL_APIENTRYP PFNGLGETUNIFORMLOCATIONPROC)(GLuint program, const GLchar* name);
typedef void (GL_APIENTRYP PFNGLLINKPROGRAMPROC)(GLuint program);
typedef void (GL_APIENTRYP PFNGLSHADERSOURCEPROC)(GLuint shader, GLsizei count, const GLchar* const* source, const GLint* length);
typedef void (GL_APIENTRYP PFNGLTEXIMAGE2DPROC)(GLenum target, GLint level, GLint internal_format, GLsizei width, GLsizei height, GLint border, GLenum format, GLenum type, const void* pixels);
typedef void (GL_APIENTRYP PFNGLTEXPARAMETERIPROC)(GLenum target, GLenum parameter, GLint value);
typedef void (GL_APIENTRYP PFNGLUNIFORM1FPROC)(GLint location, GLfloat value);
typedef void (GL_APIENTRYP PFNGLUNIFORM1IPROC)(GLint location, GLint value);
typedef void (GL_APIENTRYP PFNGLUSEPROGRAMPROC)(GLuint program);
typedef void (GL_APIENTRYP PFNGLVERTEXATTRIBPOINTERPROC)(GLuint index, GLint size, GLenum type, GLboolean normalized, GLsizei stride, const void* pointer);
typedef void (GL_APIENTRYP PFNGLVIEWPORTPROC)(GLint x, GLint y, GLsizei width, GLsizei height);
typedef GLenum (GL_APIENTRYP PFNGLCHECKFRAMEBUFFERSTATUSPROC)(GLenum target);
typedef void (GL_APIENTRYP BmsxGlReadPixelsProc)(GLint x, GLint y, GLsizei width, GLsizei height, GLenum format, GLenum type, void* pixels);

#ifdef BMSX_LIBRETRO_HOST_SNESMINI
typedef void (GL_APIENTRYP BmsxGlEglImageTargetTexture2DProc)(GLenum target, void* image);
static BmsxGlEglImageTargetTexture2DProc glEGLImageTargetTexture2DOES_ptr = NULL;
#endif

static VideoPresenter g_presenter = {
	.blit_position_attribute = -1,
	.blit_texcoord_attribute = -1,
	.blit_texture_uniform = -1,
	.blit_flip_uniform = -1,
};

static PFNGLACTIVETEXTUREPROC glActiveTexture_ptr = NULL;
static PFNGLATTACHSHADERPROC glAttachShader_ptr = NULL;
static PFNGLBINDBUFFERPROC glBindBuffer_ptr = NULL;
static PFNGLBINDFRAMEBUFFERPROC glBindFramebuffer_ptr = NULL;
static PFNGLBINDTEXTUREPROC glBindTexture_ptr = NULL;
static PFNGLBUFFERDATAPROC glBufferData_ptr = NULL;
static PFNGLCLEARPROC glClear_ptr = NULL;
static PFNGLCLEARCOLORPROC glClearColor_ptr = NULL;
static PFNGLCOMPILESHADERPROC glCompileShader_ptr = NULL;
static PFNGLCREATEPROGRAMPROC glCreateProgram_ptr = NULL;
static PFNGLCREATESHADERPROC glCreateShader_ptr = NULL;
static PFNGLDELETEBUFFERSPROC glDeleteBuffers_ptr = NULL;
static PFNGLDELETEFRAMEBUFFERSPROC glDeleteFramebuffers_ptr = NULL;
static PFNGLDELETEPROGRAMPROC glDeleteProgram_ptr = NULL;
static PFNGLDELETESHADERPROC glDeleteShader_ptr = NULL;
static PFNGLDELETETEXTURESPROC glDeleteTextures_ptr = NULL;
static PFNGLDISABLEPROC glDisable_ptr = NULL;
static PFNGLENABLEPROC glEnable_ptr = NULL;
static PFNGLBLENDFUNCPROC glBlendFunc_ptr = NULL;
static PFNGLDRAWARRAYSPROC glDrawArrays_ptr = NULL;
static PFNGLENABLEVERTEXATTRIBARRAYPROC glEnableVertexAttribArray_ptr = NULL;
static PFNGLFRAMEBUFFERTEXTURE2DPROC glFramebufferTexture2D_ptr = NULL;
static PFNGLGENBUFFERSPROC glGenBuffers_ptr = NULL;
static PFNGLGENFRAMEBUFFERSPROC glGenFramebuffers_ptr = NULL;
static PFNGLGENTEXTURESPROC glGenTextures_ptr = NULL;
static PFNGLGETATTRIBLOCATIONPROC glGetAttribLocation_ptr = NULL;
static PFNGLGETPROGRAMINFOLOGPROC glGetProgramInfoLog_ptr = NULL;
static PFNGLGETPROGRAMIVPROC glGetProgramiv_ptr = NULL;
static PFNGLGETSHADERINFOLOGPROC glGetShaderInfoLog_ptr = NULL;
static PFNGLGETSHADERIVPROC glGetShaderiv_ptr = NULL;
static PFNGLGETUNIFORMLOCATIONPROC glGetUniformLocation_ptr = NULL;
static PFNGLLINKPROGRAMPROC glLinkProgram_ptr = NULL;
static PFNGLSHADERSOURCEPROC glShaderSource_ptr = NULL;
static PFNGLTEXIMAGE2DPROC glTexImage2D_ptr = NULL;
static PFNGLTEXPARAMETERIPROC glTexParameteri_ptr = NULL;
static PFNGLUNIFORM1FPROC glUniform1f_ptr = NULL;
static PFNGLUNIFORM1IPROC glUniform1i_ptr = NULL;
static PFNGLUSEPROGRAMPROC glUseProgram_ptr = NULL;
static PFNGLVERTEXATTRIBPOINTERPROC glVertexAttribPointer_ptr = NULL;
static PFNGLVIEWPORTPROC glViewport_ptr = NULL;
static PFNGLCHECKFRAMEBUFFERSTATUSPROC glCheckFramebufferStatus_ptr = NULL;
static BmsxGlReadPixelsProc glReadPixels_ptr = NULL;

static void message_rebuild_surface(void);
static void message_mark_dirty(void);

#define ASSIGN_PROC(destination, source) do { \
	void* proc_value = (source); \
	memcpy(&(destination), &proc_value, sizeof(destination)); \
} while (0)

static uint64_t presenter_monotonic_ns(void) {
	struct timespec time;
	clock_gettime(CLOCK_MONOTONIC, &time);
	return (uint64_t)time.tv_sec * 1000000000ull + (uint64_t)time.tv_nsec;
}

static void presenter_resize_software_row(void) {
	VideoPresenter* presenter = &g_presenter;
	const size_t required_bytes =
			(size_t)presenter->surface->width * sizeof(uint32_t);
	if (required_bytes <= presenter->software_row_capacity) {
		return;
	}
	uint8_t* row = (uint8_t*)realloc(presenter->software_row, required_bytes);
	if (!row) {
		host_fatal("Software presentation row allocation failed for %zu bytes", required_bytes);
	}
	presenter->software_row = row;
	presenter->software_row_capacity = required_bytes;
}

static void presenter_update_layout(void) {
	VideoPresenter* presenter = &g_presenter;
	const int surface_width = presenter->surface->width;
	const int surface_height = presenter->surface->height;
	const unsigned source_width = presenter->source_width;
	const unsigned source_height = presenter->source_height;
	const double aspect = presenter->geometry_aspect;
	int destination_width = surface_width;
	int destination_height = (int)((double)surface_width / aspect + 0.5);
	presenter->integer_scale = 0;
	if (destination_height > surface_height) {
		destination_height = surface_height;
		destination_width = (int)((double)surface_height * aspect + 0.5);
	}
	const double source_aspect = (double)source_width / (double)source_height;
	if (fabs(aspect - source_aspect) <= 0.01) {
		const double scale_x = (double)destination_width / (double)source_width;
		const double scale_y = (double)destination_height / (double)source_height;
		const int integer_scale = (int)(scale_x < scale_y ? scale_x : scale_y);
		if (integer_scale >= 1) {
			const int snapped_width = (int)source_width * integer_scale;
			const int snapped_height = (int)source_height * integer_scale;
			if (snapped_width <= surface_width && snapped_height <= surface_height) {
				destination_width = snapped_width;
				destination_height = snapped_height;
				presenter->integer_scale = (unsigned)integer_scale;
			}
		}
	}
	if (destination_width < 1) destination_width = 1;
	if (destination_height < 1) destination_height = 1;
	presenter->destination_x = (surface_width - destination_width) / 2;
	presenter->destination_y = (surface_height - destination_height) / 2;
	presenter->destination_width = destination_width;
	presenter->destination_height = destination_height;
	presenter->layout_dirty = false;
}

static void presenter_set_source_size(unsigned width, unsigned height) {
	VideoPresenter* presenter = &g_presenter;
	if (presenter->source_width != width || presenter->source_height != height) {
		presenter->source_width = width;
		presenter->source_height = height;
		presenter->layout_dirty = true;
	}
}

static bool gl_load(void) {
#define GL_LOAD(name) do { \
	void* source_proc = bmsx_video_context_get_gl_proc(#name); \
	if (!source_proc) { \
		fprintf(stderr, "[libretro-host] missing GL proc %s\n", #name); \
		return false; \
	} \
	ASSIGN_PROC(name##_ptr, source_proc); \
} while (0)
#define BMSX_RUNTIME_SYMBOL(name) GL_LOAD(name)
#include "gles2_symbols.inc"
#undef BMSX_RUNTIME_SYMBOL
#undef GL_LOAD
	return true;
}

static void gl_set_nearest_clamp_texture_2d(void) {
	glTexParameteri_ptr(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
	glTexParameteri_ptr(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
	glTexParameteri_ptr(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
	glTexParameteri_ptr(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
}

static GLuint compile_shader(GLenum type, const char* source) {
	const GLuint shader = glCreateShader_ptr(type);
	if (!shader) {
		return 0;
	}
	glShaderSource_ptr(shader, 1, &source, NULL);
	glCompileShader_ptr(shader);
	GLint status = 0;
	glGetShaderiv_ptr(shader, GL_COMPILE_STATUS, &status);
	if (!status) {
		char log[512];
		GLsizei log_length = 0;
		glGetShaderInfoLog_ptr(shader, sizeof(log), &log_length, log);
		fprintf(stderr, "[libretro-host] shader compile failed: %s\n", log_length ? log : "(no log)");
		glDeleteShader_ptr(shader);
		return 0;
	}
	return shader;
}

static bool hw_init_blitter(void) {
	static const char* vertex_source =
		"attribute vec2 a_pos;\n"
		"attribute vec2 a_uv;\n"
		"varying vec2 v_uv;\n"
		"void main() {\n"
		"  gl_Position = vec4(a_pos, 0.0, 1.0);\n"
		"  v_uv = a_uv;\n"
		"}\n";
	static const char* fragment_source =
		"#ifdef GL_FRAGMENT_PRECISION_HIGH\n"
		"precision highp float;\n"
		"#else\n"
		"precision mediump float;\n"
		"#endif\n"
		"varying vec2 v_uv;\n"
		"uniform sampler2D u_tex;\n"
		"uniform float u_flip_y;\n"
		"void main() {\n"
		"  vec2 uv = v_uv;\n"
		"  if (u_flip_y > 0.5) uv.y = 1.0 - uv.y;\n"
		"  gl_FragColor = texture2D(u_tex, uv);\n"
		"}\n";
	const GLuint vertex_shader = compile_shader(GL_VERTEX_SHADER, vertex_source);
	if (!vertex_shader) {
		return false;
	}
	const GLuint fragment_shader = compile_shader(GL_FRAGMENT_SHADER, fragment_source);
	if (!fragment_shader) {
		glDeleteShader_ptr(vertex_shader);
		return false;
	}
	const GLuint program = glCreateProgram_ptr();
	glAttachShader_ptr(program, vertex_shader);
	glAttachShader_ptr(program, fragment_shader);
	glLinkProgram_ptr(program);
	glDeleteShader_ptr(vertex_shader);
	glDeleteShader_ptr(fragment_shader);
	GLint linked = 0;
	glGetProgramiv_ptr(program, GL_LINK_STATUS, &linked);
	if (!linked) {
		char log[512];
		GLsizei log_length = 0;
		glGetProgramInfoLog_ptr(program, sizeof(log), &log_length, log);
		fprintf(stderr, "[libretro-host] program link failed: %s\n", log_length ? log : "(no log)");
		glDeleteProgram_ptr(program);
		return false;
	}
	VideoPresenter* presenter = &g_presenter;
	presenter->blit_program = program;
	presenter->blit_position_attribute = glGetAttribLocation_ptr(program, "a_pos");
	presenter->blit_texcoord_attribute = glGetAttribLocation_ptr(program, "a_uv");
	presenter->blit_texture_uniform = glGetUniformLocation_ptr(program, "u_tex");
	presenter->blit_flip_uniform = glGetUniformLocation_ptr(program, "u_flip_y");
	const float quad[] = {
		-1.0f, -1.0f, 0.0f, 0.0f,
		1.0f, -1.0f, 1.0f, 0.0f,
		-1.0f,  1.0f, 0.0f, 1.0f,
		1.0f,  1.0f, 1.0f, 1.0f,
	};
	glGenBuffers_ptr(1, &presenter->blit_vertex_buffer);
	glBindBuffer_ptr(GL_ARRAY_BUFFER, presenter->blit_vertex_buffer);
	glBufferData_ptr(GL_ARRAY_BUFFER, (GLsizeiptr)sizeof(quad), quad, GL_STATIC_DRAW);
	return true;
}

#ifndef BMSX_LIBRETRO_HOST_SNESMINI
static bool hw_ensure_framebuffer(unsigned width, unsigned height) {
	VideoPresenter* presenter = &g_presenter;
	if (presenter->hw_texture &&
			presenter->hw_texture_width == width &&
			presenter->hw_texture_height == height) {
		return true;
	}
	if (presenter->hw_texture) {
		glDeleteTextures_ptr(1, &presenter->hw_texture);
	}
	if (presenter->hw_framebuffer) {
		glDeleteFramebuffers_ptr(1, &presenter->hw_framebuffer);
	}
	glGenTextures_ptr(1, &presenter->hw_texture);
	glBindTexture_ptr(GL_TEXTURE_2D, presenter->hw_texture);
	gl_set_nearest_clamp_texture_2d();
	glTexImage2D_ptr(
			GL_TEXTURE_2D,
			0,
			GL_RGBA,
			(GLsizei)width,
			(GLsizei)height,
			0,
			GL_RGBA,
			GL_UNSIGNED_BYTE,
			NULL);
	glGenFramebuffers_ptr(1, &presenter->hw_framebuffer);
	glBindFramebuffer_ptr(GL_FRAMEBUFFER, presenter->hw_framebuffer);
	glFramebufferTexture2D_ptr(
			GL_FRAMEBUFFER,
			GL_COLOR_ATTACHMENT0,
			GL_TEXTURE_2D,
			presenter->hw_texture,
			0);
	if (glCheckFramebufferStatus_ptr(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) {
		fprintf(stderr, "[libretro-host] FBO incomplete\n");
		glBindFramebuffer_ptr(GL_FRAMEBUFFER, 0);
		return false;
	}
	glBindFramebuffer_ptr(GL_FRAMEBUFFER, 0);
	presenter->hw_texture_width = width;
	presenter->hw_texture_height = height;
	fprintf(stderr, "[libretro-host] hw render target %ux%u\n", width, height);
	return true;
}
#endif

#ifdef BMSX_LIBRETRO_HOST_SNESMINI
static void scanout_close(void) {
	VideoPresenter* presenter = &g_presenter;
	glDeleteFramebuffers_ptr(SNESMINI_SCANOUT_BUFFERS, presenter->scanout_framebuffers);
	glDeleteTextures_ptr(SNESMINI_SCANOUT_BUFFERS, presenter->scanout_textures);
	SnesminiScanoutStatistics statistics;
	snesmini_scanout_close(&statistics);
	fprintf(stderr,
			"[libretro-host] scanout %ux%u shown=%llu page_wait_avg_us=%llu page_wait_max_us=%llu fence_wait_avg_us=%llu fence_wait_max_us=%llu\n",
			presenter->scanout_width,
			presenter->scanout_height,
			(unsigned long long)statistics.shown,
			(unsigned long long)(statistics.shown ? statistics.page_wait_ns / statistics.shown / 1000u : 0u),
			(unsigned long long)(statistics.page_wait_max_ns / 1000u),
			(unsigned long long)(statistics.shown ? statistics.fence_wait_ns / statistics.shown / 1000u : 0u),
			(unsigned long long)(statistics.fence_wait_max_ns / 1000u));
	if (statistics.timed_flips > 1u) {
		fprintf(stderr, "[libretro-host][scanout] %ux%u timed_flips=%llu elapsed_ns=%llu max_interval_ns=%llu\n",
				presenter->scanout_width, presenter->scanout_height,
				(unsigned long long)statistics.timed_flips,
				(unsigned long long)(statistics.last_flip_ns - statistics.first_flip_ns),
				(unsigned long long)statistics.max_interval_ns);
	}
	presenter->scanout_width = 0;
	presenter->scanout_height = 0;
	presenter->scanout_has_frame = false;
}

static void scanout_open(unsigned width, unsigned height) {
	VideoPresenter* presenter = &g_presenter;
	void* images[SNESMINI_SCANOUT_BUFFERS];
	snesmini_scanout_open(bmsx_video_context_egl_display(), width, height, images);
	glGenTextures_ptr(SNESMINI_SCANOUT_BUFFERS, presenter->scanout_textures);
	glGenFramebuffers_ptr(SNESMINI_SCANOUT_BUFFERS, presenter->scanout_framebuffers);
	for (unsigned index = 0; index < SNESMINI_SCANOUT_BUFFERS; ++index) {
		glBindTexture_ptr(GL_TEXTURE_2D, presenter->scanout_textures[index]);
		glEGLImageTargetTexture2DOES_ptr(GL_TEXTURE_2D, images[index]);
		gl_set_nearest_clamp_texture_2d();
		glBindFramebuffer_ptr(GL_FRAMEBUFFER, presenter->scanout_framebuffers[index]);
		glFramebufferTexture2D_ptr(
				GL_FRAMEBUFFER,
				GL_COLOR_ATTACHMENT0,
				GL_TEXTURE_2D,
				presenter->scanout_textures[index],
				0);
		if (glCheckFramebufferStatus_ptr(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) {
			host_fatal("Scanout buffer %u is not a complete framebuffer", index);
		}
	}
	presenter->scanout_width = width;
	presenter->scanout_height = height;
	presenter->scanout_buffer = 0;
	message_mark_dirty();
	fprintf(stderr, "[libretro-host] scanout %ux%u\n", width, height);
}

static uintptr_t RETRO_CALLCONV hw_get_current_framebuffer(void) {
	VideoPresenter* presenter = &g_presenter;
	if (presenter->render_target_dirty ||
			presenter->scanout_width != presenter->render_target_width ||
			presenter->scanout_height != presenter->render_target_height) {
		if (presenter->scanout_width) {
			scanout_close();
		}
		scanout_open(presenter->render_target_width, presenter->render_target_height);
		presenter->render_target_dirty = false;
	}
	snesmini_scanout_wait_flip();
	return (uintptr_t)presenter->scanout_framebuffers[presenter->scanout_buffer];
}
#else
static uintptr_t RETRO_CALLCONV hw_get_current_framebuffer(void) {
	VideoPresenter* presenter = &g_presenter;
	if (presenter->render_target_dirty ||
			!presenter->hw_texture ||
			presenter->hw_texture_width != presenter->render_target_width ||
			presenter->hw_texture_height != presenter->render_target_height) {
		if (!hw_ensure_framebuffer(
				presenter->render_target_width,
				presenter->render_target_height)) {
			return 0;
		}
		presenter->render_target_dirty = false;
	}
	return (uintptr_t)presenter->hw_framebuffer;
}
#endif

static retro_proc_address_t RETRO_CALLCONV hw_get_proc_address(const char* symbol) {
	void* source_proc = bmsx_video_context_get_gl_proc(symbol);
	if (!source_proc) {
		return NULL;
	}
	retro_proc_address_t proc = NULL;
	memcpy(&proc, &source_proc, sizeof(proc));
	return proc;
}

static const OverlayGlyph kOverlayGlyphs[] = {
	{' ', {0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00}},
	{'+', {0x00, 0x04, 0x04, 0x1F, 0x04, 0x04, 0x00}},
	{'-', {0x00, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00}},
	{'.', {0x00, 0x00, 0x00, 0x00, 0x00, 0x06, 0x06}},
	{'/', {0x01, 0x02, 0x04, 0x08, 0x10, 0x00, 0x00}},
	{':', {0x00, 0x04, 0x04, 0x00, 0x04, 0x04, 0x00}},
	{'?', {0x0E, 0x11, 0x01, 0x02, 0x04, 0x00, 0x04}},
	{'0', {0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E}},
	{'1', {0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E}},
	{'2', {0x0E, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1F}},
	{'3', {0x1E, 0x01, 0x01, 0x0E, 0x01, 0x01, 0x1E}},
	{'4', {0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02}},
	{'5', {0x1F, 0x10, 0x10, 0x1E, 0x01, 0x01, 0x1E}},
	{'6', {0x0E, 0x10, 0x10, 0x1E, 0x11, 0x11, 0x0E}},
	{'7', {0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08}},
	{'8', {0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E}},
	{'9', {0x0E, 0x11, 0x11, 0x0F, 0x01, 0x01, 0x0E}},
	{'A', {0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11}},
	{'B', {0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E}},
	{'C', {0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E}},
	{'D', {0x1E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1E}},
	{'E', {0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F}},
	{'F', {0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10}},
	{'G', {0x0E, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0F}},
	{'H', {0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11}},
	{'I', {0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E}},
	{'J', {0x07, 0x02, 0x02, 0x02, 0x12, 0x12, 0x0C}},
	{'K', {0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11}},
	{'L', {0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F}},
	{'M', {0x11, 0x1B, 0x15, 0x11, 0x11, 0x11, 0x11}},
	{'N', {0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11}},
	{'O', {0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E}},
	{'P', {0x1E, 0x11, 0x11, 0x1E, 0x10, 0x10, 0x10}},
	{'Q', {0x0E, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0D}},
	{'R', {0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11}},
	{'S', {0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E}},
	{'T', {0x1F, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04}},
	{'U', {0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E}},
	{'V', {0x11, 0x11, 0x11, 0x11, 0x0A, 0x0A, 0x04}},
	{'W', {0x11, 0x11, 0x11, 0x15, 0x15, 0x1B, 0x11}},
	{'X', {0x11, 0x0A, 0x04, 0x04, 0x04, 0x0A, 0x11}},
	{'Y', {0x11, 0x0A, 0x04, 0x04, 0x04, 0x04, 0x04}},
	{'Z', {0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F}},
	{'(', {0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02}},
	{')', {0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08}},
	{'_', {0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1F}},
};

static const uint8_t* overlay_glyph_rows(char character) {
	static const uint8_t unknown[7] = {0x0E, 0x11, 0x01, 0x02, 0x04, 0x00, 0x04};
	for (size_t index = 0; index < sizeof(kOverlayGlyphs) / sizeof(kOverlayGlyphs[0]); ++index) {
		if (kOverlayGlyphs[index].character == character) {
			return kOverlayGlyphs[index].rows;
		}
	}
	return unknown;
}

static void message_draw_pixel(
		uint8_t* surface,
		int surface_width,
		int surface_height,
		int surface_stride,
		int x,
		int y,
		uint8_t red,
		uint8_t green,
		uint8_t blue,
		uint8_t alpha) {
	if (x < 0 || y < 0 || x >= surface_width || y >= surface_height) {
		return;
	}
	uint8_t* pixel = surface + (size_t)y * (size_t)surface_stride + (size_t)x * 4u;
	pixel[0] = red;
	pixel[1] = green;
	pixel[2] = blue;
	pixel[3] = alpha;
}

static void message_draw_rect(
		uint8_t* surface,
		int surface_stride,
		int x,
		int y,
		int width,
		int height,
		uint8_t red,
		uint8_t green,
		uint8_t blue,
		uint8_t alpha) {
	for (int row = 0; row < height; ++row) {
		uint8_t* pixel = surface +
				(size_t)(y + row) * (size_t)surface_stride +
				(size_t)x * 4u;
		for (int column = 0; column < width; ++column) {
			pixel[0] = red;
			pixel[1] = green;
			pixel[2] = blue;
			pixel[3] = alpha;
			pixel += 4;
		}
	}
}

static void message_draw_character(
		uint8_t* surface,
		int surface_width,
		int surface_height,
		int surface_stride,
		int x,
		int y,
		char character,
		uint8_t red,
		uint8_t green,
		uint8_t blue,
		uint8_t alpha,
		int scale) {
	if (character >= 'a' && character <= 'z') {
		character = (char)(character - ('a' - 'A'));
	}
	const uint8_t* rows = overlay_glyph_rows(character);
	for (int row = 0; row < 7; ++row) {
		const uint8_t bits = rows[row];
		for (int column = 0; column < 5; ++column) {
			if (!(bits & (1u << (4 - column)))) {
				continue;
			}
			for (int scale_y = 0; scale_y < scale; ++scale_y) {
				for (int scale_x = 0; scale_x < scale; ++scale_x) {
					message_draw_pixel(
							surface,
							surface_width,
							surface_height,
							surface_stride,
							x + column * scale + scale_x,
							y + row * scale + scale_y,
							red,
							green,
							blue,
							alpha);
				}
			}
		}
	}
}

static void message_draw_text(
		uint8_t* surface,
		int surface_width,
		int surface_height,
		int surface_stride,
		int x,
		int y,
		const char* text,
		uint8_t red,
		uint8_t green,
		uint8_t blue,
		uint8_t alpha,
		int scale) {
	const int advance = 6 * scale;
	for (const char* character = text; *character; ++character) {
		message_draw_character(
				surface,
				surface_width,
				surface_height,
				surface_stride,
				x,
				y,
				*character,
				red,
				green,
				blue,
				alpha,
				scale);
		x += advance;
	}
}

static inline uint8_t blend_channel_u8(uint8_t source, uint8_t target, uint8_t alpha) {
	return (uint8_t)((source * alpha + target * (255 - alpha) + 127) / 255);
}

static inline uint32_t pack_xrgb8888(uint8_t red, uint8_t green, uint8_t blue) {
	return (uint32_t)((red << 16) | (green << 8) | blue);
}

static inline uint32_t blend_rgba_over_xrgb8888(
		uint32_t target,
		uint8_t red,
		uint8_t green,
		uint8_t blue,
		uint8_t alpha) {
	if (alpha == 255) {
		return pack_xrgb8888(red, green, blue);
	}
	return pack_xrgb8888(
			blend_channel_u8(red, (uint8_t)((target >> 16) & 0xFF), alpha),
			blend_channel_u8(green, (uint8_t)((target >> 8) & 0xFF), alpha),
			blend_channel_u8(blue, (uint8_t)(target & 0xFF), alpha));
}

static inline uint16_t blend_rgba_over_rgb565(
		uint16_t target,
		uint8_t red,
		uint8_t green,
		uint8_t blue,
		uint8_t alpha) {
	if (alpha == 255) {
		return bmsx_xrgb8888_to_rgb565(pack_xrgb8888(red, green, blue));
	}
	const uint32_t expanded = bmsx_rgb565_to_xrgb8888(target);
	return bmsx_xrgb8888_to_rgb565(pack_xrgb8888(
			blend_channel_u8(red, (uint8_t)((expanded >> 16) & 0xFF), alpha),
			blend_channel_u8(green, (uint8_t)((expanded >> 8) & 0xFF), alpha),
			blend_channel_u8(blue, (uint8_t)(expanded & 0xFF), alpha)));
}

static void blit_rgba_line_xrgb8888(uint32_t* target, const uint8_t* source, int width) {
	for (int x = 0; x < width; ++x) {
		const uint8_t* rgba = source + (size_t)x * 4u;
		if (rgba[3]) {
			target[x] = blend_rgba_over_xrgb8888(
					target[x],
					rgba[0],
					rgba[1],
					rgba[2],
					rgba[3]);
		}
	}
}

static void blit_rgba_line_rgb565(uint16_t* target, const uint8_t* source, int width) {
	for (int x = 0; x < width; ++x) {
		const uint8_t* rgba = source + (size_t)x * 4u;
		if (rgba[3]) {
			target[x] = blend_rgba_over_rgb565(
					target[x],
					rgba[0],
					rgba[1],
					rgba[2],
					rgba[3]);
		}
	}
}

static void message_blit_software(void) {
	VideoPresenter* presenter = &g_presenter;
	VideoMessage* message = &presenter->message;
	int source_x = 0;
	int source_y = 0;
	int source_x_end = message->surface_width;
	int source_y_end = message->surface_height;
	if (message->x < 0) source_x = -message->x;
	if (message->y < 0) source_y = -message->y;
	if (message->x + source_x_end > presenter->surface->width) {
		source_x_end = presenter->surface->width - message->x;
	}
	if (message->y + source_y_end > presenter->surface->height) {
		source_y_end = presenter->surface->height - message->y;
	}
	if (source_x >= source_x_end || source_y >= source_y_end) {
		return;
	}
	const int width = source_x_end - source_x;
	switch (presenter->surface->bits_per_pixel) {
		case 32:
			for (int y = source_y; y < source_y_end; ++y) {
				uint8_t* target = presenter->surface->pixels +
						(size_t)(message->y + y) * (size_t)presenter->surface->stride +
						(size_t)(message->x + source_x) * 4u;
				const uint8_t* source = message->surface +
						(size_t)y * (size_t)message->surface_stride +
						(size_t)source_x * 4u;
				blit_rgba_line_xrgb8888((uint32_t*)target, source, width);
			}
			break;
		case 16:
			for (int y = source_y; y < source_y_end; ++y) {
				uint8_t* target = presenter->surface->pixels +
						(size_t)(message->y + y) * (size_t)presenter->surface->stride +
						(size_t)(message->x + source_x) * 2u;
				const uint8_t* source = message->surface +
						(size_t)y * (size_t)message->surface_stride +
						(size_t)source_x * 4u;
				blit_rgba_line_rgb565((uint16_t*)target, source, width);
			}
			break;
		default:
			host_fatal("Unsupported video surface bpp: %d", presenter->surface->bits_per_pixel);
	}
}

// The message draws into the frame the display shows: on the SNES Mini the
// scanout buffer at the core's size, elsewhere the host surface.
static void message_target_size(int* width, int* height) {
	VideoPresenter* presenter = &g_presenter;
#ifdef BMSX_LIBRETRO_HOST_SNESMINI
	if (presenter->uses_hw_render) {
		*width = (int)presenter->scanout_width;
		*height = (int)presenter->scanout_height;
		return;
	}
#endif
	*width = presenter->surface->width;
	*height = presenter->surface->height;
}

static bool message_target_top_down(void) {
#ifdef BMSX_LIBRETRO_HOST_SNESMINI
	return g_presenter.uses_hw_render;
#else
	return false;
#endif
}

static void hw_begin_blit(GLuint texture, float flip_y) {
	VideoPresenter* presenter = &g_presenter;
	glUseProgram_ptr(presenter->blit_program);
	glActiveTexture_ptr(GL_TEXTURE0);
	glBindTexture_ptr(GL_TEXTURE_2D, texture);
	if (presenter->blit_texture_uniform >= 0) {
		glUniform1i_ptr(presenter->blit_texture_uniform, 0);
	}
	if (presenter->blit_flip_uniform >= 0) {
		glUniform1f_ptr(presenter->blit_flip_uniform, flip_y);
	}
}

static void hw_enable_blit_attributes(void) {
	VideoPresenter* presenter = &g_presenter;
	if (presenter->blit_position_attribute >= 0) {
		glEnableVertexAttribArray_ptr((GLuint)presenter->blit_position_attribute);
		glVertexAttribPointer_ptr(
				(GLuint)presenter->blit_position_attribute,
				2,
				GL_FLOAT,
				GL_FALSE,
				4 * (GLsizei)sizeof(float),
				(void*)0);
	}
	if (presenter->blit_texcoord_attribute >= 0) {
		glEnableVertexAttribArray_ptr((GLuint)presenter->blit_texcoord_attribute);
		glVertexAttribPointer_ptr(
				(GLuint)presenter->blit_texcoord_attribute,
				2,
				GL_FLOAT,
				GL_FALSE,
				4 * (GLsizei)sizeof(float),
				(void*)(2 * sizeof(float)));
	}
}

#ifndef BMSX_LIBRETRO_HOST_SNESMINI
static void hw_bind_static_blit_vertex_buffer(void) {
	glBindBuffer_ptr(GL_ARRAY_BUFFER, g_presenter.blit_vertex_buffer);
	hw_enable_blit_attributes();
}
#endif

static void message_update_gl_texture(void) {
	VideoMessage* message = &g_presenter.message;
	if (!message->texture ||
			message->texture_width != message->surface_width ||
			message->texture_height != message->surface_height) {
		if (message->texture) {
			glDeleteTextures_ptr(1, &message->texture);
		}
		glGenTextures_ptr(1, &message->texture);
		glBindTexture_ptr(GL_TEXTURE_2D, message->texture);
		gl_set_nearest_clamp_texture_2d();
		message->texture_width = message->surface_width;
		message->texture_height = message->surface_height;
	} else {
		glBindTexture_ptr(GL_TEXTURE_2D, message->texture);
	}
	glTexImage2D_ptr(
			GL_TEXTURE_2D,
			0,
			GL_RGBA,
			(GLsizei)message->surface_width,
			(GLsizei)message->surface_height,
			0,
			GL_RGBA,
			GL_UNSIGNED_BYTE,
			message->surface);
	message->gl_dirty = false;
}

static void message_update_gl_vertex_buffer(void) {
	VideoPresenter* presenter = &g_presenter;
	VideoMessage* message = &presenter->message;
	if (!message->vertex_buffer) {
		glGenBuffers_ptr(1, &message->vertex_buffer);
	}
	int target_width, target_height;
	message_target_size(&target_width, &target_height);
	// A window surface holds GL's bottom row first, a scanout buffer its top row.
	const float row_direction = message_target_top_down() ? -1.0f : 1.0f;
	const float left = ((float)message->x / (float)target_width) * 2.0f - 1.0f;
	const float right =
			((float)(message->x + message->surface_width) /
				(float)target_width) * 2.0f - 1.0f;
	const float top = row_direction * (1.0f -
			((float)message->y / (float)target_height) * 2.0f);
	const float bottom = row_direction * (1.0f -
			((float)(message->y + message->surface_height) /
				(float)target_height) * 2.0f);
	const float quad[] = {
		left,  bottom, 0.0f, 0.0f,
		right, bottom, 1.0f, 0.0f,
		left,  top,    0.0f, 1.0f,
		right, top,    1.0f, 1.0f,
	};
	glBindBuffer_ptr(GL_ARRAY_BUFFER, message->vertex_buffer);
	glBufferData_ptr(GL_ARRAY_BUFFER, (GLsizeiptr)sizeof(quad), quad, GL_DYNAMIC_DRAW);
	message->vertex_buffer_dirty = false;
}

static void message_render_hardware(void) {
	VideoPresenter* presenter = &g_presenter;
	VideoMessage* message = &presenter->message;
	if (!message->frames_left) {
		return;
	}
	if (message->dirty) {
		message_rebuild_surface();
	}
	if (message->gl_dirty) {
		message_update_gl_texture();
	}
	if (message->vertex_buffer_dirty) {
		message_update_gl_vertex_buffer();
	} else {
		glBindBuffer_ptr(GL_ARRAY_BUFFER, message->vertex_buffer);
	}
	int target_width, target_height;
	message_target_size(&target_width, &target_height);
	glViewport_ptr(0, 0, target_width, target_height);
	glDisable_ptr(GL_DEPTH_TEST);
	glDisable_ptr(GL_CULL_FACE);
	glEnable_ptr(GL_BLEND);
	glBlendFunc_ptr(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
	hw_begin_blit(message->texture, 1.0f);
	hw_enable_blit_attributes();
	glDrawArrays_ptr(GL_TRIANGLE_STRIP, 0, 4);
	glDisable_ptr(GL_BLEND);
}

static void message_mark_dirty(void) {
	VideoMessage* message = &g_presenter.message;
	message->dirty = true;
	message->gl_dirty = true;
	message->vertex_buffer_dirty = true;
}

static unsigned message_default_frames(void) {
	const unsigned frames = (unsigned)(g_presenter.target_fps * 2.0 + 0.5);
	return frames < 60 ? 60 : frames;
}

static void message_clear(void) {
	VideoMessage* message = &g_presenter.message;
	message->text[0] = '\0';
	message->line_count = 0;
	message->frames_left = 0;
	message_mark_dirty();
}

static void message_tick(void) {
	VideoMessage* message = &g_presenter.message;
	--message->frames_left;
	if (!message->frames_left) {
		message_clear();
	}
}

static void message_build_lines(int maximum_characters) {
	VideoMessage* message = &g_presenter.message;
	message->line_count = 0;
	const char* text = message->text;
	while (*text && message->line_count < kMessageMaxLines) {
		while (*text == ' ' || *text == '\t' || *text == '\r') {
			++text;
		}
		if (*text == '\n') {
			++text;
			continue;
		}
		int length = 0;
		int last_space = -1;
		while (text[length] && text[length] != '\n' && length < maximum_characters) {
			if (text[length] == ' ' || text[length] == '\t') {
				last_space = length;
			}
			++length;
		}
		int take = length;
		if (text[length] != '\n' && length >= maximum_characters && last_space > 0) {
			take = last_space;
		}
		if (take <= 0) {
			break;
		}
		if (take >= kMessageMaxLine) {
			take = kMessageMaxLine - 1;
		}
		char* line = message->lines[message->line_count];
		memcpy(line, text, (size_t)take);
		line[take] = '\0';
		size_t line_length = strlen(line);
		while (line_length > 0 &&
				(line[line_length - 1] == ' ' || line[line_length - 1] == '\t')) {
			line[--line_length] = '\0';
		}
		++message->line_count;
		text += take;
		while (*text == ' ' || *text == '\t') {
			++text;
		}
		if (*text == '\n') {
			++text;
		}
	}
	if (*text && message->line_count > 0) {
		char* line = message->lines[message->line_count - 1];
		const size_t line_length = strlen(line);
		if (line_length + 3 < kMessageMaxLine) {
			strcat(line, "...");
		} else if (line_length >= 3) {
			line[line_length - 3] = '.';
			line[line_length - 2] = '.';
			line[line_length - 1] = '.';
		}
	}
}

static void message_rebuild_surface(void) {
	VideoPresenter* presenter = &g_presenter;
	VideoMessage* message = &presenter->message;
	int output_width, output_height;
	message_target_size(&output_width, &output_height);
	int scale = 2;
	const int padding = 6;
	const int maximum_width = output_width - 24;
	if (maximum_width < 40) {
		return;
	}
	int maximum_characters = maximum_width / (6 * scale);
	if (maximum_characters < 12) {
		scale = 1;
		maximum_characters = maximum_width / 6;
	}
	if (maximum_characters < 8) {
		maximum_characters = 8;
	}
	message_build_lines(maximum_characters);
	if (!message->line_count) {
		return;
	}
	int maximum_line_length = 0;
	for (int line_index = 0; line_index < message->line_count; ++line_index) {
		const int line_length = (int)strlen(message->lines[line_index]);
		if (line_length > maximum_line_length) {
			maximum_line_length = line_length;
		}
	}
	const int line_height = 7 * scale + 2;
	int surface_width = maximum_line_length * 6 * scale + padding * 2;
	int surface_height = message->line_count * line_height + padding * 2;
	if (surface_width > output_width - 8) {
		surface_width = output_width - 8;
	}
	if (surface_height > output_height - 8) {
		surface_height = output_height - 8;
	}
	if (surface_width < 1 || surface_height < 1) {
		return;
	}
	if (surface_width != message->surface_width || surface_height != message->surface_height) {
		uint8_t* surface = (uint8_t*)realloc(
				message->surface,
				(size_t)surface_width * (size_t)surface_height * 4u);
		if (!surface) {
			host_fatal(
					"Message surface allocation failed for %dx%d",
					surface_width,
					surface_height);
		}
		message->surface = surface;
		message->surface_width = surface_width;
		message->surface_height = surface_height;
		message->surface_stride = surface_width * 4;
	}
	message->x = 8;
	message->y = output_height - message->surface_height - 12;
	if (message->y < 0) message->y = 0;
	message_draw_rect(
			message->surface,
			message->surface_stride,
			0,
			0,
			message->surface_width,
			message->surface_height,
			8,
			8,
			8,
			180);
	for (int line_index = 0; line_index < message->line_count; ++line_index) {
		message_draw_text(
				message->surface,
				message->surface_width,
				message->surface_height,
				message->surface_stride,
				padding,
				padding + line_index * line_height,
				message->lines[line_index],
				240,
				240,
				240,
				255,
				scale);
	}
	message->dirty = false;
	message->gl_dirty = true;
	message->vertex_buffer_dirty = true;
}

static void message_render_software(void) {
	VideoMessage* message = &g_presenter.message;
	if (!message->frames_left) {
		return;
	}
	if (message->dirty) {
		message_rebuild_surface();
	}
	message_blit_software();
}

static inline void write_xrgb8888_as_rgba(uint8_t* target, uint32_t pixel) {
	target[0] = (uint8_t)((pixel >> 16) & 0xFF);
	target[1] = (uint8_t)((pixel >> 8) & 0xFF);
	target[2] = (uint8_t)(pixel & 0xFF);
	target[3] = 255;
}

static void copy_surface_row_to_rgba(uint8_t* target, const uint8_t* source, int width) {
	switch (g_presenter.surface->bits_per_pixel) {
		case 32: {
			const uint32_t* pixels = (const uint32_t*)source;
			for (int x = 0; x < width; ++x) {
				write_xrgb8888_as_rgba(target + (size_t)x * 4u, pixels[x]);
			}
			break;
		}
		case 16: {
			const uint16_t* pixels = (const uint16_t*)source;
			for (int x = 0; x < width; ++x) {
				write_xrgb8888_as_rgba(
						target + (size_t)x * 4u,
						bmsx_rgb565_to_xrgb8888(pixels[x]));
			}
			break;
		}
		default:
			host_fatal(
					"Unsupported video surface bpp: %d",
					g_presenter.surface->bits_per_pixel);
	}
}

static uint8_t* capture_pixels(size_t required_bytes) {
	VideoPresenter* presenter = &g_presenter;
	if (required_bytes > presenter->capture_pixel_capacity) {
		uint8_t* pixels = (uint8_t*)realloc(
				presenter->capture_pixels,
				required_bytes);
		if (!pixels) {
			host_fatal("Screenshot allocation failed for %zu bytes", required_bytes);
		}
		presenter->capture_pixels = pixels;
		presenter->capture_pixel_capacity = required_bytes;
	}
	return presenter->capture_pixels;
}

static uint8_t* capture_software_pixels(void) {
	BmsxVideoSurface* surface = g_presenter.surface;
	uint8_t* pixels = capture_pixels((size_t)surface->width * surface->height * 4u);
	for (int y = 0; y < surface->height; ++y) {
		copy_surface_row_to_rgba(
				pixels + (size_t)y * (size_t)surface->width * 4u,
				surface->pixels + (size_t)y * (size_t)surface->stride,
				surface->width);
	}
	return pixels;
}

// The core frame holds its top row first, like a PNG.
static uint8_t* capture_hardware_pixels(unsigned width, unsigned height, GLuint framebuffer) {
	uint8_t* pixels = capture_pixels((size_t)width * height * 4u);
	glBindFramebuffer_ptr(GL_FRAMEBUFFER, framebuffer);
	glReadPixels_ptr(0, 0, (GLsizei)width, (GLsizei)height, GL_RGBA, GL_UNSIGNED_BYTE, pixels);
	glBindFramebuffer_ptr(GL_FRAMEBUFFER, 0);
	return pixels;
}

#ifndef BMSX_LIBRETRO_HOST_SNESMINI
// The window surface holds GL's bottom row first.
static uint8_t* capture_surface_pixels(unsigned width, unsigned height) {
	uint8_t* pixels = capture_hardware_pixels(width, height, 0);
	uint32_t* words = (uint32_t*)pixels;
	for (unsigned y = 0; y < height / 2u; ++y) {
		uint32_t* top = words + (size_t)y * width;
		uint32_t* bottom = words + (size_t)(height - 1u - y) * width;
		for (unsigned x = 0; x < width; ++x) {
			const uint32_t word = top[x];
			top[x] = bottom[x];
			bottom[x] = word;
		}
	}
	return pixels;
}
#endif

#ifdef BMSX_LIBRETRO_HOST_SNESMINI
// Interactive coordinates refer to the screen: the capture scales the scanout
// buffer into its window the way the display engine does.
static uint8_t* capture_screen_pixels(GLuint framebuffer, unsigned width, unsigned height) {
	VideoPresenter* presenter = &g_presenter;
	uint8_t* frame = (uint8_t*)malloc((size_t)width * height * 4u);
	if (!frame) {
		host_fatal("Screen capture allocation failed for %ux%u", width, height);
	}
	glBindFramebuffer_ptr(GL_FRAMEBUFFER, framebuffer);
	glReadPixels_ptr(0, 0, (GLsizei)width, (GLsizei)height, GL_RGBA, GL_UNSIGNED_BYTE, frame);
	const int screen_width = presenter->surface->width, screen_height = presenter->surface->height;
	uint32_t* screen = (uint32_t*)capture_pixels((size_t)screen_width * screen_height * 4u);
	const uint32_t* source = (const uint32_t*)frame;
	for (int y = 0; y < screen_height; ++y) {
		uint32_t* row = screen + (size_t)y * screen_width;
		const int window_y = y - presenter->destination_y;
		const bool inside_y = window_y >= 0 && window_y < presenter->destination_height;
		const uint32_t* source_row = source + (size_t)(inside_y ? window_y * (int)height / presenter->destination_height : 0) * width;
		for (int x = 0; x < screen_width; ++x) {
			const int window_x = x - presenter->destination_x;
			row[x] = inside_y && window_x >= 0 && window_x < presenter->destination_width
				? source_row[window_x * (int)width / presenter->destination_width]
				: 0xff000000u;
		}
	}
	free(frame);
	return (uint8_t*)screen;
}
#endif

bool video_presenter_save_screenshot(const char* path) {
	VideoPresenter* presenter = &g_presenter;
#ifdef BMSX_LIBRETRO_HOST_SNESMINI
	if (presenter->uses_hw_render) {
		if (!presenter->scanout_has_frame) return false;
		const unsigned width = presenter->scanout_width, height = presenter->scanout_height;
		return screenshot_save_png(path, width, height, capture_hardware_pixels(width, height,
				presenter->scanout_framebuffers[presenter->scanout_buffer ^ 1u]));
	}
#endif
	if (presenter->uses_hw_render) {
		if (!presenter->hw_texture) return false;
		const unsigned width = presenter->hw_texture_width, height = presenter->hw_texture_height;
		return screenshot_save_png(path, width, height,
				capture_hardware_pixels(width, height, presenter->hw_framebuffer));
	}
	BmsxVideoSurface* surface = presenter->surface;
	return screenshot_save_png(path, (uint32_t)surface->width, (uint32_t)surface->height,
			capture_software_pixels());
}

static void capture_software_frame(void) {
	VideoPresenter* presenter = &g_presenter;
	uint64_t capture_frame;
	const bool controlled = host_control_capture_pending();
	if (!controlled && !input_timeline_consume_presented_capture(&capture_frame)) {
		return;
	}
	BmsxVideoSurface* surface = presenter->surface;
	uint8_t* pixels = capture_software_pixels();
	char filename[128];
	if (!controlled) snprintf(filename, sizeof(filename), "frame_%05llu.png", (unsigned long long)capture_frame);
	const char* capture_filename = controlled ? host_control_capture_filename() : filename;
	const bool saved = screenshot_save_png(
			capture_filename,
			(uint32_t)surface->width,
			(uint32_t)surface->height,
			pixels);
	if (controlled) host_control_capture_complete(surface->width, surface->height, saved);
	else if (!saved) host_fatal("Screenshot save failed: %s", filename);
}

static void capture_hardware_frame(GLuint framebuffer, unsigned width, unsigned height) {
	VideoPresenter* presenter = &g_presenter;
	uint64_t capture_frame;
	const bool controlled = host_control_capture_pending();
	if (!controlled && !input_timeline_consume_presented_capture(&capture_frame)) {
		return;
	}
	if (controlled) {
		// Interactive coordinates refer to the final host surface, including letterboxing.
		width = (unsigned)presenter->surface->width;
		height = (unsigned)presenter->surface->height;
	}
#ifdef BMSX_LIBRETRO_HOST_SNESMINI
	uint8_t* pixels = controlled
			? capture_screen_pixels(framebuffer, presenter->scanout_width, presenter->scanout_height)
			: capture_hardware_pixels(width, height, framebuffer);
#else
	uint8_t* pixels = controlled
			? capture_surface_pixels(width, height)
			: capture_hardware_pixels(width, height, framebuffer);
#endif
	char filename[128];
	if (!controlled) snprintf(filename, sizeof(filename), "frame_%05llu.png", (unsigned long long)capture_frame);
	const char* capture_filename = controlled ? host_control_capture_filename() : filename;
	const bool saved = screenshot_save_png(capture_filename, width, height, pixels);
	if (controlled) host_control_capture_complete(width, height, saved);
	else if (!saved) host_fatal("Screenshot save failed: %s", filename);
}

#ifdef BMSX_LIBRETRO_HOST_SNESMINI
static bool present_hardware_frame(void) {
	VideoPresenter* presenter = &g_presenter;
	const uint64_t timing_start_ns =
			presenter->frame_timing->record_frame ? presenter_monotonic_ns() : 0u;
	if (!presenter->scanout_width) {
		return false;
	}
	if (presenter->layout_dirty) {
		presenter_update_layout();
	}
	const unsigned buffer = presenter->scanout_buffer;
	const GLuint framebuffer = presenter->scanout_framebuffers[buffer];
	glBindFramebuffer_ptr(GL_FRAMEBUFFER, framebuffer);
	message_render_hardware();
	capture_hardware_frame(framebuffer, presenter->scanout_width, presenter->scanout_height);
	snesmini_scanout_flip(buffer, (SnesminiScanoutWindow){
		presenter->destination_x,
		presenter->destination_y,
		presenter->destination_width,
		presenter->destination_height,
	}, presenter->frame_timing->record_frame);
	presenter->scanout_buffer ^= 1u;
	presenter->scanout_has_frame = true;
	if (presenter->frame_timing->record_frame) {
		presenter->frame_timing->current_blit_ns +=
				presenter_monotonic_ns() - timing_start_ns;
		presenter->frame_timing->current_blit_ran = true;
	}
	return true;
}
#else
static bool present_hardware_frame(void) {
	VideoPresenter* presenter = &g_presenter;
	const uint64_t timing_start_ns =
			presenter->frame_timing->record_frame ? presenter_monotonic_ns() : 0u;
	if (!presenter->hw_texture) {
		return false;
	}
	if (presenter->layout_dirty) {
		presenter_update_layout();
	}
	glBindFramebuffer_ptr(GL_FRAMEBUFFER, 0);
	glViewport_ptr(0, 0, presenter->surface->width, presenter->surface->height);
	glClearColor_ptr(0.0f, 0.0f, 0.0f, 1.0f);
	glClear_ptr(GL_COLOR_BUFFER_BIT);
	glViewport_ptr(
			presenter->destination_x,
			presenter->destination_y,
			presenter->destination_width,
			presenter->destination_height);
	glDisable_ptr(GL_BLEND);
	glDisable_ptr(GL_DEPTH_TEST);
	glDisable_ptr(GL_CULL_FACE);
	hw_begin_blit(
			presenter->hw_texture,
			presenter->hw_render.bottom_left_origin ? 0.0f : 1.0f);
	hw_bind_static_blit_vertex_buffer();
	glDrawArrays_ptr(GL_TRIANGLE_STRIP, 0, 4);
	message_render_hardware();
	capture_hardware_frame(
			presenter->hw_framebuffer,
			presenter->hw_texture_width,
			presenter->hw_texture_height);
	if (presenter->frame_timing->record_frame) {
		presenter->frame_timing->current_blit_ns +=
				presenter_monotonic_ns() - timing_start_ns;
		presenter->frame_timing->current_blit_ran = true;
	}
	return true;
}
#endif

void video_presenter_open(
		BmsxVideoSurface* surface,
		BmsxFrameTimingState* frame_timing) {
	g_presenter = (VideoPresenter){
		.surface = surface,
		.frame_timing = frame_timing,
		.source_width = 320,
		.source_height = 240,
		.geometry_aspect = 4.0f / 3.0f,
		.layout_dirty = true,
		.blit_position_attribute = -1,
		.blit_texcoord_attribute = -1,
		.blit_texture_uniform = -1,
		.blit_flip_uniform = -1,
	};
	presenter_resize_software_row();
	presenter_update_layout();
}

void video_presenter_close(void) {
	VideoPresenter* presenter = &g_presenter;
#ifdef BMSX_LIBRETRO_HOST_SNESMINI
	if (presenter->scanout_width) {
		scanout_close();
	}
#endif
	if (presenter->uses_hw_render) {
		const GLuint buffers[] = {
			presenter->blit_vertex_buffer,
			presenter->message.vertex_buffer,
		};
		const GLuint textures[] = {
			presenter->hw_texture,
			presenter->message.texture,
		};
		glDeleteBuffers_ptr(2, buffers);
		glDeleteTextures_ptr(2, textures);
		glDeleteFramebuffers_ptr(1, &presenter->hw_framebuffer);
		glDeleteProgram_ptr(presenter->blit_program);
	}
	free(presenter->message.surface);
	free(presenter->software_row);
	free(presenter->capture_pixels);
	memset(presenter, 0, sizeof(*presenter));
}

void video_presenter_update_geometry(const struct retro_game_geometry* geometry) {
	VideoPresenter* presenter = &g_presenter;
	presenter->render_target_width = geometry->base_width;
	presenter->render_target_height = geometry->base_height;
	presenter->geometry_aspect = geometry->aspect_ratio > 0.0f
		? geometry->aspect_ratio
		: (float)geometry->base_width / (float)geometry->base_height;
	presenter->render_target_dirty = true;
	presenter->layout_dirty = true;
	presenter_set_source_size(geometry->base_width, geometry->base_height);
#ifdef BMSX_LIBRETRO_HOST_SDL
	if (bmsx_video_context_prepare_software_frame(
			geometry->base_width,
			geometry->base_height)) {
		video_presenter_surface_changed();
	}
#endif
}

void video_presenter_update_av_info(const struct retro_system_av_info* av_info) {
	video_presenter_update_geometry(&av_info->geometry);
	g_presenter.target_fps = av_info->timing.fps;
}

bool video_presenter_accept_pixel_format(enum retro_pixel_format pixel_format) {
	return pixel_format == RETRO_PIXEL_FORMAT_XRGB8888;
}

bool video_presenter_negotiate_hw_render(
		struct retro_hw_render_callback* callback) {
	if (callback->context_type != RETRO_HW_CONTEXT_OPENGLES2 ||
			!bmsx_video_context_enable_gles2() ||
			!gl_load() ||
			!hw_init_blitter()) {
		return false;
	}
#ifdef BMSX_LIBRETRO_HOST_SNESMINI
	ASSIGN_PROC(glEGLImageTargetTexture2DOES_ptr, bmsx_video_context_get_gl_proc("glEGLImageTargetTexture2DOES"));
	if (!glEGLImageTargetTexture2DOES_ptr) {
		host_fatal("The SNES Mini scanout needs glEGLImageTargetTexture2DOES");
	}
#endif
	callback->get_current_framebuffer = hw_get_current_framebuffer;
	callback->get_proc_address = hw_get_proc_address;
	g_presenter.hw_render = *callback;
	g_presenter.uses_hw_render = true;
	g_presenter.core_context_pending_reset =
			g_presenter.hw_render.context_reset != NULL;
	return true;
}

void video_presenter_activate_core_context(void) {
	VideoPresenter* presenter = &g_presenter;
	if (presenter->core_context_pending_reset) {
		presenter->hw_render.context_reset();
		presenter->core_context_pending_reset = false;
	}
}

void video_presenter_destroy_core_context(void) {
	VideoPresenter* presenter = &g_presenter;
	if (presenter->uses_hw_render && presenter->hw_render.context_destroy) {
		presenter->hw_render.context_destroy();
	}
}

void video_presenter_post_message(const struct retro_message* message) {
	if (!message || !message->msg || !message->msg[0]) {
		return;
	}
	fprintf(stderr,
			"[libretro-host][MSG] (%u) %s\n",
			message->frames,
			message->msg);
	VideoMessage* active_message = &g_presenter.message;
	snprintf(
			active_message->text,
			sizeof(active_message->text),
			"%s",
			message->msg);
	active_message->frames_left =
			message->frames ? message->frames : message_default_frames();
	message_mark_dirty();
}

void video_presenter_surface_changed(void) {
	presenter_resize_software_row();
	g_presenter.layout_dirty = true;
	message_mark_dirty();
}

void video_presenter_begin_frame(bool drop_presentation) {
	VideoPresenter* presenter = &g_presenter;
	presenter->drop_presentation = drop_presentation;
	presenter->presented_frame = false;
	presenter->frame_timing->current_video_frame_received = false;
	presenter->frame_timing->current_blit_ns = 0u;
	presenter->frame_timing->current_swap_ns = 0u;
	presenter->frame_timing->current_blit_ran = false;
	presenter->frame_timing->current_swap_ran = false;
}

bool video_presenter_frame_enabled(void) {
	return !g_presenter.drop_presentation;
}

bool video_presenter_end_frame(void) {
	return g_presenter.presented_frame;
}

void video_presenter_refresh(
		const void* data,
		unsigned width,
		unsigned height,
		size_t pitch) {
	VideoPresenter* presenter = &g_presenter;
	presenter->frame_timing->current_video_frame_received = data != NULL;
	if (presenter->message.frames_left) {
		message_tick();
	}
	if (width && height) {
		presenter_set_source_size(width, height);
	}
	if (presenter->drop_presentation) {
		return;
	}
	if (presenter->uses_hw_render && data == RETRO_HW_FRAME_BUFFER_VALID) {
		if (present_hardware_frame()) {
			presenter->presented_frame = true;
		}
#ifdef BMSX_LIBRETRO_HOST_SNESMINI
		return;
#endif
		const uint64_t swap_start_ns =
				presenter->frame_timing->record_frame
					? presenter_monotonic_ns()
					: 0u;
		bmsx_video_context_swap_buffers();
		if (presenter->frame_timing->record_frame) {
			presenter->frame_timing->current_swap_ns +=
					presenter_monotonic_ns() - swap_start_ns;
			presenter->frame_timing->current_swap_ran = true;
		}
		return;
	}
	if (!data || !width || !height) {
		return;
	}
	if (presenter->layout_dirty) {
		presenter_update_layout();
	}
	bmsx_software_frame_blit_xrgb8888(
			presenter->surface,
			presenter->destination_x,
			presenter->destination_y,
			presenter->destination_width,
			presenter->destination_height,
			presenter->integer_scale,
			presenter->software_row,
			data,
			width,
			height,
			pitch);
	capture_software_frame();
	message_render_software();
	presenter->presented_frame = true;
#ifdef BMSX_LIBRETRO_HOST_SDL
	bmsx_video_context_present_software();
#endif
}

static int16_t pointer_axis(int position, int start, int extent) {
	if (extent <= 1) {
		return 0;
	}
	if (position < start) {
		position = start;
	} else if (position >= start + extent) {
		position = start + extent - 1;
	}
	const int64_t range = extent - 1;
	return (int16_t)(
			(((int64_t)(position - start) * 65534 + range / 2) / range) -
			32767);
}

void video_presenter_map_surface_point(
		int surface_x,
		int surface_y,
		int16_t* pointer_x,
		int16_t* pointer_y,
		bool* inside_game_viewport) {
	VideoPresenter* presenter = &g_presenter;
	if (presenter->layout_dirty) {
		presenter_update_layout();
	}
	*pointer_x = pointer_axis(
			surface_x,
			presenter->destination_x,
			presenter->destination_width);
	*pointer_y = pointer_axis(
			surface_y,
			presenter->destination_y,
			presenter->destination_height);
	*inside_game_viewport =
			surface_x >= presenter->destination_x &&
			surface_y >= presenter->destination_y &&
			surface_x < presenter->destination_x + presenter->destination_width &&
			surface_y < presenter->destination_y + presenter->destination_height;
}
