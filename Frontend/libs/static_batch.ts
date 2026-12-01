/*
 * Function to merge many boxes (the roads, the buildings, ...) in a single
 * shape. The position and the size of every box are applied to its vertices,
 * so the whole group can be drawn with one call and without a transformation.
 * Every box has 24 vertices, so keep the groups under 2700 boxes (65535 / 24).
 */

'use strict';

import type { Arrays } from 'twgl-base.js';

// A box with its center and its full size
type Box = {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
};

// The 6 faces of a cube from -0.5 to 0.5: the normal, and the 4 corners
// in counter clockwise order, when seen from the outside
const FACES: { normal: number[], corners: number[][] }[] = [
    { normal: [0, 0, 1], corners: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
    { normal: [0, 0, -1], corners: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
    { normal: [0, 1, 0], corners: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
    { normal: [0, -1, 0], corners: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
    { normal: [1, 0, 0], corners: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
    { normal: [-1, 0, 0], corners: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
];

function mergeBoxes(boxes: Box[]): Arrays {
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];

    for (const box of boxes) {
        for (const face of FACES) {
            const first = positions.length / 3;
            for (const corner of face.corners) {
                positions.push(
                    box.x + corner[0] * box.sx / 2,
                    box.y + corner[1] * box.sy / 2,
                    box.z + corner[2] * box.sz / 2,
                );
                normals.push(face.normal[0], face.normal[1], face.normal[2]);
            }
            indices.push(first, first + 1, first + 2,   first, first + 2, first + 3);
        }
    }

    return {
        a_position: { numComponents: 3, data: positions },
        a_normal: { numComponents: 3, data: normals },
        indices: { numComponents: 3, data: indices },
    };
}

export { mergeBoxes, type Box };
