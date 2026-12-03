#version 300 es
/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in writing this shader.
 * Claude helped with ideas, suggestions on how to implement the features, and drafts of the
 * code, which I then reviewed, ran and tested myself (browser tests) before adding it to the
 * project.
 */

// Position of the corner on the screen (from -1 to 1)
out vec2 v_ndc;

void main() {
    // One big triangle that covers the whole screen, with no buffers
    vec2 corners[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
    v_ndc = corners[gl_VertexID];
    gl_Position = vec4(v_ndc, 1.0, 1.0);
}
