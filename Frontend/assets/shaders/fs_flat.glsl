#version 300 es
precision highp float;

in vec3 v_normal;
in vec3 v_surfaceToLight;
in vec3 v_surfaceToView;

// Scene uniforms
uniform vec4 u_ambientLight;
uniform vec4 u_diffuseLight;
uniform vec4 u_specularLight;
uniform float u_shininess;

// Model uniforms
uniform vec4 u_color;

out vec4 outColor;

void main() {
    // The vectors are interpolated, so they must be normalized again
    vec3 normal = normalize(v_normal);
    vec3 surfToLightDirection = normalize(v_surfaceToLight);
    vec3 surfToViewDirection = normalize(v_surfaceToView);

    // Reflection vector of the Phong model
    vec3 reflectionVector = 2.0 * dot(surfToLightDirection, normal) * normal
        - surfToLightDirection;

    float diffuse = max(dot(normal, surfToLightDirection), 0.0);
    float specular = 0.0;
    if (diffuse > 0.0) {
        float specularDot = dot(surfToViewDirection, reflectionVector);
        if (specularDot > 0.0) {
            specular = pow(specularDot, u_shininess);
        }
    }

    // The three parts of the Phong lighting model
    vec3 ambientColor = u_color.rgb * u_ambientLight.rgb;
    vec3 diffuseColor = diffuse * u_color.rgb * u_diffuseLight.rgb;
    vec3 specularColor = specular * u_specularLight.rgb;

    outColor = vec4(ambientColor + diffuseColor + specularColor, u_color.a);
}