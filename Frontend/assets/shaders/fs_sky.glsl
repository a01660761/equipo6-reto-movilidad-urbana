#version 300 es
/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in writing this shader.
 * Claude helped with ideas, suggestions on how to implement the features, and drafts of the
 * code, which I then reviewed, ran and tested myself (browser tests) before adding it to the
 * project.
 */
precision highp float;

in vec2 v_ndc;

uniform mat4 u_inverseViewProjection;
uniform vec3 u_cameraPosition;
uniform vec3 u_sunDirection;
uniform vec3 u_skyColor;
// 0 is the night and 1 is the day
uniform float u_daylight;
uniform float u_time;

out vec4 outColor;

// Random number between 0 and 1 for a point of a 3D grid
float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

// Smooth noise: random numbers in the corners of a cube, mixed smoothly
float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(mix(hash(i + vec3(0.0, 0.0, 0.0)), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
            mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
        mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
            mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
        f.z);
}

// Several layers of noise: big shapes plus smaller details, like a real cloud
float fbm(vec3 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
        value += amplitude * noise(p);
        p = p * 2.02 + vec3(1.7, 9.2, 3.1);
        amplitude *= 0.5;
    }
    return value;
}

void main() {
    // Direction of the view ray of this pixel
    vec4 world = u_inverseViewProjection * vec4(v_ndc, 1.0, 1.0);
    vec3 direction = normalize(world.xyz / world.w - u_cameraPosition);

    // Sky: during the day it is lighter near the horizon and darker up (and the
    // same below, as the sky is all around). At night it is all the same color.
    float height = abs(direction.y);
    vec3 horizon = mix(u_skyColor, vec3(1.0), 0.6 * u_daylight);
    vec3 sky = mix(horizon, u_skyColor, smoothstep(0.0, 0.7, height));

    // Stars: some cells of a grid of directions are bright points. They fade out
    // while the day comes.
    float starAlpha = clamp(1.0 - 1.5 * u_daylight, 0.0, 1.0);
    if (starAlpha > 0.0) {
        float star = step(0.998, hash(floor(direction * 300.0)));
        sky = mix(sky, vec3(1.0, 1.0, 0.9), star * starAlpha);
    }

    // The clouds appear while the day comes (at night there are none)
    float cloudAmount = smoothstep(0.2, 0.8, u_daylight);
    if (cloudAmount > 0.0) {
        // Noise on the directions around the camera, moving slowly
        vec3 p = direction * 3.0 + vec3(u_time * 0.01, 0.0, 0.0);
        float density = fbm(p);
        float cloud = smoothstep(0.50, 0.75, density);

        // Light of the cloud: it is brighter where the density drops towards the sun,
        // and grey-blue in the parts that face away from it
        float towardSun = fbm(p + u_sunDirection * 0.12);
        float light = clamp(0.5 + (density - towardSun) * 4.0, 0.0, 1.0);
        vec3 cloudColor = mix(vec3(0.62, 0.68, 0.78), vec3(1.0), light);
        cloudColor *= 0.3 + 0.7 * cloudAmount;

        sky = mix(sky, cloudColor, cloud * cloudAmount);
    }

    outColor = vec4(sky, 1.0);
}
