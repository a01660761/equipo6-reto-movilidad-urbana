#version 300 es
precision highp float;

in vec3 v_normal;
in vec4 v_color;

out vec4 outColor;

void main() {
    // Same simple directional light as fs_flat.glsl
    vec3 lightDirection = normalize(vec3(0.4, 1.0, 0.6));
    float light = 0.45 + 0.55 * max(dot(normalize(v_normal), lightDirection), 0.0);
    outColor = vec4(v_color.rgb * light, v_color.a);
}
