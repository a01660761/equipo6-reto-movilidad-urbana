#version 300 es
in vec4 a_position;

uniform mat4 u_viewProjection;

void main() {
    gl_Position = u_viewProjection * a_position;
    // Size of every star in pixels
    gl_PointSize = 2.0;
}