#version 300 es
/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in modifying this shader
 * (Phong lighting and point lights for the traffic lights). Claude helped with ideas,
 * suggestions on how to implement the features, and drafts of the code, which I then reviewed,
 * ran and tested myself (browser tests) before adding it to the project.
 */
precision highp float;

in vec3 v_normal;
in vec3 v_surfaceToLight;
in vec3 v_surfaceToView;
in vec3 v_worldPosition;

// Scene uniforms
uniform vec4 u_ambientLight;
uniform vec4 u_diffuseLight;
uniform vec4 u_specularLight;
uniform float u_shininess;

// Point lights: the traffic lights that are green or red. Every one lights
// only the area around it, up to its radius. city.ts writes in the next line
// the number of point lights of the map, so none is left without light.
const int MAX_POINT_LIGHTS = 8;
uniform int u_pointLightCount;
uniform vec3 u_pointLightPosition[MAX_POINT_LIGHTS];
uniform vec3 u_pointLightColor[MAX_POINT_LIGHTS];
uniform float u_pointLightRadius;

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

    // Light of every point light: it is 1 at the lamp and 0 at the radius,
    // so only the surfaces near the traffic light receive it
    vec3 pointLightColor = vec3(0.0);
    for (int i = 0; i < u_pointLightCount; i++) {
        vec3 surfToPoint = u_pointLightPosition[i] - v_worldPosition;
        float distanceToPoint = length(surfToPoint);
        if (distanceToPoint >= u_pointLightRadius) {
            continue;
        }
        float attenuation = 1.0 - distanceToPoint / u_pointLightRadius;
        attenuation *= attenuation;
        float pointDiffuse = max(dot(normal, surfToPoint / distanceToPoint), 0.0);
        pointLightColor += pointDiffuse * attenuation * u_pointLightColor[i];
    }

    // The three parts of the Phong lighting model, and the point lights
    vec3 ambientColor = u_color.rgb * u_ambientLight.rgb;
    vec3 diffuseColor = (diffuse * u_diffuseLight.rgb + pointLightColor) * u_color.rgb;
    vec3 specularColor = specular * u_specularLight.rgb;

    outColor = vec4(ambientColor + diffuseColor + specularColor, u_color.a);
}
