#version 300 es
in vec4 a_position;
in vec3 a_normal;
// One matrix and one color for every copy (instance) of the shape
in mat4 a_world;
in vec4 a_color;

uniform mat4 u_viewProjection;

out vec3 v_normal;
out vec4 v_color;

void main() {
    gl_Position = u_viewProjection * a_world * a_position;
    // The matrix only has rotations, translations and a uniform scale,
    // so it can be used to turn the normals too
    v_normal = mat3(a_world) * a_normal;
    v_color = a_color;
}
