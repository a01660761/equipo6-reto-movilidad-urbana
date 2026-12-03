#version 300 es
/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in writing this shader.
 * Claude helped with ideas, suggestions on how to implement the features, and drafts of the
 * code, which I then reviewed, ran and tested myself (browser tests) before adding it to the
 * project.
 */
precision highp float;

uniform vec4 u_color;

out vec4 outColor;

void main() {
    // No lighting: the shape shows its own color, like a lamp
    outColor = u_color;
}
