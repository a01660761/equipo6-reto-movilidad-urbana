/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in writing this code.
 * Claude helped with ideas, suggestions on how to implement the features, and drafts of the
 * code, which I then reviewed, ran and tested myself (type check and browser tests) before
 * adding it to the project. - Ariel Pulver (A01786822)
 */
/*
 * Loader for OBJ files with their MTL file. The model is split in one part
 * for each material, so every part can be drawn with its own color.
 * Only triangles (or polygons that can be cut in triangles) are supported.
 * The vertices that have the same position and normal are shared, using indices.
 */

import * as twgl from 'twgl-base.js';
import { type Color } from './color.ts';

// A piece of a model that uses a single material
type ObjPart = {
    material: string;
    color: Color;           // Diffuse color (Kd) of the material
    arrays: twgl.Arrays;
};

async function fetchText(url: string): Promise<string> {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Could not load ${url}`);
    }
    return await response.text();
}

// Reads the diffuse color (Kd) of every material of an MTL file
function parseMtl(text: string): Map<string, Color> {
    const colors = new Map<string, Color>();
    let current = '';
    for (const line of text.split('\n')) {
        const words = line.trim().split(/\s+/);
        if (words[0] === 'newmtl') {
            current = words[1];
        } else if (words[0] === 'Kd' && current !== '') {
            colors.set(current, [Number(words[1]), Number(words[2]), Number(words[3]), 1]);
        }
    }
    return colors;
}

async function loadObj(url: string): Promise<ObjPart[]> {
    const text = await fetchText(url);
    // The MTL file is in the same folder as the OBJ file
    const folder = url.substring(0, url.lastIndexOf('/') + 1);

    const positions: number[][] = [];
    const normals: number[][] = [];
    let colors = new Map<string, Color>();

    // Vertex data of each material, in the order they appear.
    // The lookup finds a vertex that was already added (same position and normal).
    type Group = {
        positions: number[],
        normals: number[],
        indices: number[],
        lookup: Map<string, number>,
    };
    const groups = new Map<string, Group>();
    let group: Group | undefined = undefined;

    for (const line of text.split('\n')) {
        const words = line.trim().split(/\s+/);

        if (words[0] === 'mtllib') {
            colors = parseMtl(await fetchText(folder + words[1]));

        } else if (words[0] === 'v') {
            positions.push([Number(words[1]), Number(words[2]), Number(words[3])]);

        } else if (words[0] === 'vn') {
            normals.push([Number(words[1]), Number(words[2]), Number(words[3])]);

        } else if (words[0] === 'usemtl') {
            group = groups.get(words[1]);
            if (group === undefined) {
                group = { positions: [], normals: [], indices: [], lookup: new Map() };
                groups.set(words[1], group);
            }

        } else if (words[0] === 'f' && group !== undefined) {
            // A triangle for every three corners (v/vt/vn)
            for (let i = 2; i < words.length - 1; i++) {
                for (const corner of [words[1], words[i], words[i + 1]]) {
                    const index = corner.split('/');
                    const key = index[0] + '/' + index[2];
                    let found = group.lookup.get(key);
                    if (found === undefined) {
                        found = group.positions.length / 3;
                        group.positions.push(...positions[Number(index[0]) - 1]);
                        group.normals.push(...normals[Number(index[2]) - 1]);
                        group.lookup.set(key, found);
                    }
                    group.indices.push(found);
                }
            }
        }
    }

    const parts: ObjPart[] = [];
    for (const [material, data] of groups) {
        parts.push({
            material: material,
            color: colors.get(material) ?? [0.8, 0.8, 0.8, 1],
            arrays: {
                a_position: { numComponents: 3, data: data.positions },
                a_normal: { numComponents: 3, data: data.normals },
                indices: { numComponents: 3, data: data.indices },
            },
        });
    }
    if (parts.length === 0) {
        throw new Error(`No faces found in ${url}`);
    }
    return parts;
}

export { loadObj, type ObjPart };
