#version 300 es
precision highp float;

uniform vec4 u_color;

out vec4 outColor;

void main() {
    // No lighting: the shape shows its own color, like a lamp
    outColor = u_color;
}
