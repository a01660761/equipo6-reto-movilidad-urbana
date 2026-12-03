#version 300 es
/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in writing this shader.
 * Claude helped with ideas, suggestions on how to implement the features, and drafts of the
 * code, which I then reviewed, ran and tested myself (browser tests) before adding it to the
 * project.
 */
in vec4 a_position;

uniform mat4 u_worldViewProjection;

void main() {
    gl_Position = u_worldViewProjection * a_position;
}
