#version 300 es
/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in modifying this shader
 * (Phong lighting and point lights for the traffic lights). Claude helped with ideas,
 * suggestions on how to implement the features, and drafts of the code, which I then reviewed,
 * ran and tested myself (browser tests) before adding it to the project.
 */
in vec4 a_position;
in vec3 a_normal;

// Scene uniforms
uniform vec3 u_lightWorldPosition;
uniform vec3 u_viewWorldPosition;

// Model uniforms
uniform mat4 u_world;
uniform mat4 u_worldInverseTransform;
uniform mat4 u_worldViewProjection;

out vec3 v_normal;
out vec3 v_surfaceToLight;
out vec3 v_surfaceToView;
out vec3 v_worldPosition;

void main() {
    gl_Position = u_worldViewProjection * a_position;

    // Transform the normal vector along with the object
    v_normal = mat3(u_worldInverseTransform) * a_normal;

    // World position of the surface
    vec3 surfaceWorldPosition = (u_world * a_position).xyz;

    v_worldPosition = surfaceWorldPosition;

    // Directions from the surface to the light and to the camera
    v_surfaceToLight = u_lightWorldPosition - surfaceWorldPosition;
    v_surfaceToView = u_viewWorldPosition - surfaceWorldPosition;
}
