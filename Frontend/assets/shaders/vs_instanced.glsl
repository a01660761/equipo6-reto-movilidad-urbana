#version 300 es
/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in modifying this shader
 * (Phong lighting and point lights for the traffic lights). Claude helped with ideas,
 * suggestions on how to implement the features, and drafts of the code, which I then reviewed,
 * ran and tested myself (browser tests) before adding it to the project.
 */
in vec4 a_position;
in vec3 a_normal;
// One matrix and one color for every copy (instance) of the shape
in mat4 a_world;
in vec4 a_color;

// Scene uniforms
uniform mat4 u_viewProjection;
uniform vec3 u_lightWorldPosition;
uniform vec3 u_viewWorldPosition;

out vec3 v_normal;
out vec3 v_surfaceToLight;
out vec3 v_surfaceToView;
out vec3 v_worldPosition;
out vec4 v_color;

void main() {
    vec4 worldPosition = a_world * a_position;
    gl_Position = u_viewProjection * worldPosition;

    // The matrix only has rotations, translations and a uniform scale,
    // so it can be used to turn the normals too
    v_normal = mat3(a_world) * a_normal;

    v_worldPosition = worldPosition.xyz;

    // Directions from the surface to the light and to the camera
    v_surfaceToLight = u_lightWorldPosition - worldPosition.xyz;
    v_surfaceToView = u_viewWorldPosition - worldPosition.xyz;

    v_color = a_color;
}
