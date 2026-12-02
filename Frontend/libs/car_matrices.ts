/*
 * Matrices to place a car and its wheels in the city. They are used to
 * draw all the cars of a model at once, with one matrix for every copy.
 * In the model files the front of the car is +x, and in the scene it is +z.
 */

'use strict';

import { M4, V3, type Mat4, type Vec3 } from './3d-lib.ts';

// Matrix of the body of a car: scale of the model, heading of the car
// (with 90 degrees less, to change the front from +x to +z) and position
function carMatrix(position: Vec3, heading: number, scale: number): Mat4 {
    let transforms: Mat4 = M4.scale(V3.create(scale, scale, scale));
    transforms = M4.multiply(M4.rotationY(heading - Math.PI / 2), transforms);
    transforms = M4.multiply(M4.translation(position), transforms);
    return transforms;
}

// Part of the matrix of a wheel that never changes: the turn of 90 degrees,
// so the rim is on the outside, and the offset inside the car
// (in the units of the model files)
function wheelFixedMatrix(offset: number[], turn: number): Mat4 {
    let transforms: Mat4 = M4.rotationY(turn);
    transforms = M4.multiply(M4.translation(V3.create(offset[0], offset[1], offset[2])), transforms);
    return transforms;
}

// Matrix of a wheel: the roll comes first, then the fixed part, then the car
function wheelMatrix(car: Mat4, fixed: Mat4, roll: number): Mat4 {
    let transforms: Mat4 = M4.multiply(fixed, M4.rotationX(roll));
    transforms = M4.multiply(car, transforms);
    return transforms;
}

export { carMatrix, wheelFixedMatrix, wheelMatrix };
