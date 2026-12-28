#pragma once

namespace bmsx {

class OpenGLES2Backend;

void initGxGpu(OpenGLES2Backend& backend);
void shutdownGxGpu(OpenGLES2Backend& backend);

} // namespace bmsx
