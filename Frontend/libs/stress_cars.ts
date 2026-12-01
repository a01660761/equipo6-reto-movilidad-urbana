/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in writing this code.
 * Claude helped with ideas, suggestions on how to implement the features, and drafts of the
 * code, which I then reviewed, ran and tested myself (type check and browser tests) before
 * adding it to the project.
 */

/*
 * Fake cars to test the speed of the scene with many cars (100 to 250),
 * because the server only sends one. They are only created when the page
 * is opened with ?stress=250 at the end of the address. They drive over the
 * roads of the map, one cell at every step.
 */

'use strict';

import { type CarState, type CityMap, type MapCell } from './city_api.ts';

// The direction of the roads, as a step in x and z
const OFFSETS: Record<string, [number, number]> = {
    Right: [1, 0],
    Left: [-1, 0],
    Up: [0, 1],
    Down: [0, -1],
};
const NEIGHBORS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

class StressCars {
    private cells: Map<string, MapCell> = new Map();
    private cars: CarState[] = [];
    // Simple random numbers, so every test is the same
    private seed: number = 12345;

    constructor(city: CityMap, count: number) {
        const roads: MapCell[] = [];
        for (const cell of city.cells) {
            if (cell.type === 'road' || cell.type === 'trafficLight') {
                this.cells.set(`${cell.x}_${cell.z}`, cell);
            }
            if (cell.type === 'road') {
                roads.push(cell);
            }
        }

        // Every car starts in a random road
        for (let i = 0; i < count && roads.length > 0; i++) {
            const cell = roads[Math.floor(this.random() * roads.length)];
            this.cars.push({ id: `stress_${i}`, x: cell.x, z: cell.z });
        }
    }

    private random(): number {
        this.seed = (this.seed * 1664525 + 1013904223) % 4294967296;
        return this.seed / 4294967296;
    }

    // Moves every car one cell, and returns where they are
    advance(): CarState[] {
        for (const car of this.cars) {
            const here = this.cells.get(`${car.x}_${car.z}`);
            const offset = OFFSETS[here?.dir ?? ''];

            // Follow the direction of the road, if there is a road in front
            if (offset !== undefined && this.cells.has(`${car.x + offset[0]}_${car.z + offset[1]}`)) {
                car.x += offset[0];
                car.z += offset[1];
                continue;
            }

            // Otherwise, go to any road next to the car (or stay)
            const options = NEIGHBORS.filter(([dx, dz]) => this.cells.has(`${car.x + dx}_${car.z + dz}`));
            if (options.length > 0) {
                const [dx, dz] = options[Math.floor(this.random() * options.length)];
                car.x += dx;
                car.z += dz;
            }
        }
        return this.cars.map((car) => ({ id: car.id, x: car.x, z: car.z }));
    }
}

export { StressCars };
