/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in writing this code.
 * Claude helped with ideas, suggestions on how to implement the features, and drafts of the
 * code, which I then reviewed, ran and tested myself (type check and browser tests) before
 * adding it to the project.
 */


/*
 * Scene of the city: draws the map (roads, obstacles, destinations and
 * traffic lights) and the cars, using the 8-bit models of the cars.
 * The map and the state of the simulation come from the Flask server.
 *
 * To be able to draw many cars (100 to 250):
 *  - the static parts of the map are merged in a few big shapes
 *  - all the cars of a model are drawn at once, using instances
 */

'use strict';

import * as twgl from 'twgl-base.js';
import { M4, V3, type Mat4, type Vec3 } from '../libs/3d-lib';
import { Scene } from '../libs/scene_multi_shader.js';
import { type Color } from '../libs/color.ts';
import { Object3DProgram } from '../libs/object3d_multi_shader.ts';
import { Camera3D } from '../libs/camera3d.ts';
import { cubeFaceColors } from '../libs/shapes.ts';
import { loadObj, type ObjPart } from '../libs/obj_loader.ts';
import { mergeBoxes, type Box } from '../libs/static_batch.ts';
import { carMatrix, wheelFixedMatrix, wheelMatrix } from '../libs/car_matrices.ts';
import { StressCars } from '../libs/stress_cars.ts';
import { resetCity, getCityMap, stepCity, type CityMap, type CityState, type MapCell } from '../libs/city_api.ts';

// Define the shader code, using GLSL 3.00
import vsFlatGLSL from '../assets/shaders/vs_flat.glsl?raw';
import fsFlatGLSL from '../assets/shaders/fs_flat.glsl?raw';
import vsInstancedGLSL from '../assets/shaders/vs_instanced.glsl?raw';
import fsInstancedGLSL from '../assets/shaders/fs_instanced.glsl?raw';

// Each direction has a slightly different tint, to check the orientation
const ROAD_COLORS: Record<string, Color> = {
    Right: [0.28, 0.30, 0.38, 1],
    Left: [0.38, 0.30, 0.28, 1],
    Up: [0.28, 0.38, 0.30, 1],
    Down: [0.38, 0.36, 0.26, 1],
};
const ROAD_DEFAULT: Color = [0.30, 0.30, 0.30, 1];
const OBSTACLE_COLOR: Color = [0.55, 0.50, 0.45, 1];
const DESTINATION_COLOR: Color = [0.20, 0.50, 0.90, 1];
const POST_COLOR: Color = [0.20, 0.20, 0.20, 1];
const LAMP_COLOR: Color = [0.95, 0.80, 0.10, 1];
const GREEN: Color = [0.10, 0.80, 0.20, 1];
const RED: Color = [0.90, 0.15, 0.10, 1];

// Every box has 24 vertices, so a shape with this many boxes has less than
// 65535 vertices, the limit of the indices
const MAX_BOXES = 2500;
const IDENTITY: Mat4 = M4.identity();

// Models of the cars (the files are in public/models). In the model files the
// front of the car is the +x direction, the wheels are centered in x = front
// and x = rear, at z = +-WHEEL_SIDE, and they have a radius of 0.75.
type CarModel = {
    file: string;
    front: number;
    rear: number;
};
const CAR_MODELS: CarModel[] = [
    { file: 'deportivo_rojo', front: 2.625, rear: -2.625 },
    { file: 'pickup_naranja', front: 3.0, rear: -3.0 },
    { file: 'van_blanco', front: 3.0, rear: -3.0 },
    { file: 'hatchback_celeste', front: 1.875, rear: -2.25 },
];
const WHEEL_SIDE = 1.6875;
const WHEEL_HEIGHT = 0.75;
// The models are about 9 units long, and a cell of the city is 1 unit
const MODEL_SCALE = 0.1;
const WHEEL_RADIUS = 0.75 * MODEL_SCALE;
// Name of the material of the paint, to give each car its own color
const PAINT_MATERIAL = 'RedPaint';
const PAINT_COLORS: Color[] = [
    [0.80, 0.04, 0.09, 1],
    [0.10, 0.30, 0.85, 1],
    [0.95, 0.80, 0.10, 1],
    [0.10, 0.65, 0.25, 1],
    [0.95, 0.45, 0.10, 1],
    [0.90, 0.90, 0.90, 1],
    [0.55, 0.20, 0.75, 1],
];
// Height of the top of the road, where the cars drive
const GROUND = 0.05;

// A car of the simulation. In the scene, the front of the car is the +z direction.
type Car = {
    id: string;
    model: number;          // Index in CAR_MODELS
    paint: Color;           // Color of the paint of this car
    from: Vec3;             // Position at the start of the step
    to: Vec3;               // Position at the end of the step
    pos: Vec3;              // Current position, between from and to
    heading: number;        // Rotation around the Y axis (radians)
    distance: number;       // Distance traveled before the current step
    stepLength: number;     // Distance of the current step
};

// A part of a model that is already in the scene, with the name of its object
type ModelPart = {
    name: string;
    material: string;
    color: Color;
};

// A wheel inside a car: the fixed part of its matrix, and the direction of its roll
type Wheel = {
    matrix: Mat4;
    rollSign: number;
};

class CityScene extends Scene {

    camera: Camera3D;
    city: CityMap;
    // The lamps of the traffic lights, that change color
    cityObjects: Object3DProgram[] = [];
    // The lamp of each traffic light, by id (to change its color)
    lamps: Map<string, Object3DProgram> = new Map();
    // The static boxes of the map, grouped by color, and the shapes made from them
    staticBoxes: Map<string, { color: Color, boxes: Box[] }> = new Map();
    staticShapes: { name: string, color: Color }[] = [];
    // The cars in the scene, by id
    cars: Map<string, Car> = new Map();
    // Number of cars created, to choose the model and the color of the next one
    carCount: number = 0;
    // Parts of the body of each model of car, and of the wheel
    carParts: ModelPart[][] = [];
    wheelParts: ModelPart[] = [];
    // The four wheels of each model of car
    wheels: Wheel[][] = [];

    // Id of the current run of the simulation, given by the server
    runId: string = '';
    // True while a request for the next step is waiting for the server
    waiting: boolean = false;

    // Simulation step shown, and time since the last update (in milliseconds)
    step: number = 0;
    running: boolean = true;
    elapsed: number = 0;
    updateDelay: number = 1000;

    // Fake cars to test many cars, and the count of frames per second
    stress: StressCars | null = null;
    frames: number = 0;
    frameTime: number = 0;

    constructor(
        gl: WebGL2RenderingContext,
        city: CityMap,
        carModels: ObjPart[][],
        wheelModel: ObjPart[],
        state: CityState,
        stressCount: number = 0,
    ) {
        super(gl, {
            flat: {vs: vsFlatGLSL, fs: fsFlatGLSL},
            instanced: {vs: vsInstancedGLSL, fs: fsInstancedGLSL},
        });

        this.city = city;

        // Camera looking at the center of the map
        this.camera = new Camera3D(
            0,                                          // ID
            Math.max(city.width, city.height) * 1.3,    // Distance to target
            0,                                          // Azimut
            1.2,                                        // Elevation
            [0, 0, 10],
            [(city.width - 1) / 2, 0, (city.height - 1) / 2]);
        this.camera.setupControls();

        // Base shape for the lamps of the traffic lights
        this.addObject('cube', 'flat', cubeFaceColors(0.5), [1, 1, 1, 1]);

        // Every part of the models of the cars is an object of the scene
        this.wheelParts = this.addModel('wheel', wheelModel);
        carModels.forEach((model, i) => {
            this.carParts.push(this.addModel(`car${i}`, model));
            this.wheels.push(this.createWheels(CAR_MODELS[i]));
        });

        // The map is merged in a few shapes
        for (const cell of city.cells) {
            this.buildCell(cell);
        }
        this.buildStatic();

        if (stressCount > 0) {
            this.stress = new StressCars(city, stressCount);
        }

        // Show the first state of the simulation
        this.applyState(state);
    }

    // Adds the parts of a model as objects of the scene. Every part is drawn
    // with instances, so it has a matrix and a color for each copy.
    addModel(prefix: string, parts: ObjPart[]): ModelPart[] {
        const { gl } = this;
        return parts.map((part) => {
            const name = `${prefix}_${part.material}`;
            const worlds = {
                numComponents: 16, data: new Float32Array(16), divisor: 1, drawType: gl.DYNAMIC_DRAW,
            };
            const colors = {
                numComponents: 4, data: new Float32Array(4), divisor: 1, drawType: gl.DYNAMIC_DRAW,
            };
            const arrays: twgl.Arrays = { ...part.arrays, a_world: worlds, a_color: colors };
            this.addObject(name, 'instanced', arrays, part.color);
            return { name: name, material: part.material, color: part.color };
        });
    }

    // The fixed part of the matrix of the four wheels of a model of car.
    // The wheel model has its axis along x, with the rim towards +x.
    // It is turned 90 degrees, so the rim is on the outside of the car.
    // The roll has the opposite sign on the two sides of the car.
    createWheels(model: CarModel): Wheel[] {
        const wheels: Wheel[] = [];
        for (const x of [model.front, model.rear]) {
            for (const side of [1, -1]) {
                wheels.push({
                    matrix: wheelFixedMatrix([x, WHEEL_HEIGHT, side * WHEEL_SIDE], -side * Math.PI / 2),
                    rollSign: -side,
                });
            }
        }
        return wheels;
    }

    // The server sends z counting from the bottom of the map file.
    // Flip it back, so the 3D city looks like the map file.
    sceneZ(z: number): number {
        return this.city.height - 1 - z;
    }

    // Creates a copy of the base cube with its position, scale and color
    place(
        name: string,
        color: Color,
        x: number, y: number, z: number,
        sx: number, sy: number, sz: number,
    ): Object3DProgram {
        const object = this.duplicateObject(name, 'cube', color);
        object.setPosition(x, y, z);
        object.transforms.s = { x: sx, y: sy, z: sz };
        this.cityObjects.push(object);
        return object;
    }

    // Saves a box of the static map, to be merged with the others of its color
    addBox(
        color: Color,
        x: number, y: number, z: number,
        sx: number, sy: number, sz: number,
    ): void {
        const key = color.join(',');
        let group = this.staticBoxes.get(key);
        if (group === undefined) {
            group = { color: color, boxes: [] };
            this.staticBoxes.set(key, group);
        }
        group.boxes.push({ x: x, y: y, z: z, sx: sx, sy: sy, sz: sz });
    }

    // Merges the boxes of every color in shapes, to draw them with few calls
    buildStatic(): void {
        for (const group of this.staticBoxes.values()) {
            for (let i = 0; i < group.boxes.length; i += MAX_BOXES) {
                const name = `static_${this.staticShapes.length}`;
                this.addObject(name, 'flat', mergeBoxes(group.boxes.slice(i, i + MAX_BOXES)), group.color);
                this.staticShapes.push({ name: name, color: group.color });
            }
        }
    }

    buildCell(cell: MapCell): void {
        const x = cell.x;
        const z = this.sceneZ(cell.z);
        const name = `${x}_${z}`;

        if (cell.type === 'road') {
            const color = ROAD_COLORS[cell.dir ?? ''] ?? ROAD_DEFAULT;
            this.addBox(color, x, 0, z, 1, 0.1, 1);

        } else if (cell.type === 'obstacle') {
            this.addBox(OBSTACLE_COLOR, x, 0.35, z, 0.9, 0.8, 0.9);

        } else if (cell.type === 'destination') {
            this.addBox(DESTINATION_COLOR, x, 0, z, 1, 0.1, 1);

        } else if (cell.type === 'trafficLight') {
            // Road below, a post and the lamp on top (only the lamp changes)
            this.addBox(ROAD_DEFAULT, x, 0, z, 1, 0.1, 1);
            this.addBox(POST_COLOR, x, 0.6, z, 0.2, 1.2, 0.2);
            const lamp = this.place(`lamp_${name}`, LAMP_COLOR, x, 1.4, z, 0.5, 0.4, 0.5);
            this.lamps.set(cell.id ?? name, lamp);
        }
    }

    // Updates the scene with the state of the simulation
    applyState(state: CityState): void {
        this.runId = state.runId;
        this.step = state.step;
        // With the test of many cars the fake cars keep moving
        this.running = state.running || this.stress !== null;

        // The cars of the server, and the fake ones for the test
        const cars = this.stress === null ? state.cars : state.cars.concat(this.stress.advance());

        // Create the new cars and set where the existing ones have to go
        const present = new Set<string>();
        for (const car of cars) {
            present.add(car.id);

            const target: Vec3 = V3.create(car.x, GROUND, this.sceneZ(car.z));

            const existing = this.cars.get(car.id);
            if (existing === undefined) {
                // A new car appears directly in its cell
                this.cars.set(car.id, {
                    id: car.id,
                    model: this.carCount % CAR_MODELS.length,
                    paint: PAINT_COLORS[this.carCount % PAINT_COLORS.length],
                    from: target,
                    to: target,
                    pos: V3.create(target[0], target[1], target[2]),
                    heading: 0,
                    distance: 0,
                    stepLength: 0,
                });
                this.carCount++;
            } else {
                // An existing car starts moving from where it is now
                existing.distance += existing.stepLength;
                existing.from = V3.create(existing.pos[0], existing.pos[1], existing.pos[2]);
                existing.to = target;

                const dx = target[0] - existing.from[0];
                const dz = target[2] - existing.from[2];
                existing.stepLength = Math.hypot(dx, dz);

                // Turn towards the direction of the movement
                if (existing.stepLength > 0.01) {
                    existing.heading = Math.atan2(dx, dz);
                }
            }
        }

        // Remove the cars that are not in the state anymore (they arrived)
        for (const id of this.cars.keys()) {
            if (!present.has(id)) {
                this.cars.delete(id);
            }
        }

        // Color of the lamp of each traffic light
        for (const light of state.trafficLights) {
            const lamp = this.lamps.get(light.id);
            if (lamp !== undefined) {
                lamp.color = light.state === 'green' ? GREEN : RED;
            }
        }
    }

    // Asks the server for the next step of the simulation, one request at a time
    async requestStep(): Promise<void> {
        this.waiting = true;
        const state = await stepCity(this.runId);
        this.waiting = false;

        if (state === null) {
            // Stop asking, so the server is not flooded with failed requests
            this.running = false;
            console.log('Could not get the next step. The simulation stopped.');
            return;
        }

        console.log(`Step ${state.step}: ${state.cars.length} cars, ` +
                    `completed trips: ${state.completedTrips}`);
        this.elapsed = 0;
        this.applyState(state);
    }

    // Draws a shape with the final matrix already built
    drawTransformed(
        shape: string,
        color: Color,
        transforms: Mat4,
        viewProjectionMatrix: Mat4,
    ): void {
        // World-View-Projection
        const wvpMat: Mat4 = M4.multiply(viewProjectionMatrix, transforms);

        // The matrix to be used for normal transformations
        const normalMat = M4.transpose(M4.inverse(transforms));

        const uniforms = {
            u_worldViewProjection: wvpMat,
            u_worldInverseTransform: normalMat,
            u_color: color,
        };

        this.drawObject(shape, uniforms);
    }

    prepareObject(object: Object3DProgram, viewProjectionMatrix: Mat4): void {
        // Prepare the vector for translation and scale
        const v3_tra: Vec3 = object.posArray;
        const v3_sca: Vec3 = object.scaArray;

        // Create the individual transform matrices
        const scaMat: Mat4 = M4.scale(v3_sca);
        const rotXMat: Mat4 = M4.rotationX(object.transforms.rr.x);
        const rotYMat: Mat4 = M4.rotationY(object.transforms.rr.y);
        const rotZMat: Mat4 = M4.rotationZ(object.transforms.rr.z);
        const traMat: Mat4 = M4.translation(v3_tra);

        // Create the composite matrix with all transformations
        let transforms: Mat4 = M4.identity();
        transforms = M4.multiply(scaMat, transforms);
        transforms = M4.multiply(rotXMat, transforms);
        transforms = M4.multiply(rotYMat, transforms);
        transforms = M4.multiply(rotZMat, transforms);
        transforms = M4.multiply(traMat, transforms);

        this.drawTransformed('cube', object.color, transforms, viewProjectionMatrix);
    }

    // Draws many copies of a shape with one call. Every copy has its own
    // matrix (16 numbers) and color (4 numbers) in the arrays.
    drawInstanced(
        shape: string,
        worlds: Float32Array,
        colors: Float32Array,
        count: number,
        viewProjectionMatrix: Mat4,
    ): void {
        if (count === 0) {
            return;
        }
        const { gl } = this;
        const object = this.getObject(shape);
        const attribs = object.bufferInfo.attribs;
        if (attribs === undefined) {
            return;
        }

        gl.useProgram(object.programInfo.program);
        twgl.setUniforms(object.programInfo, { u_viewProjection: viewProjectionMatrix });
        // Send the data of the copies to the GPU
        twgl.setAttribInfoBufferFromArray(gl, attribs.a_world, worlds);
        twgl.setAttribInfoBufferFromArray(gl, attribs.a_color, colors);
        gl.bindVertexArray(object.vao);
        twgl.drawBufferInfo(gl, object.bufferInfo, gl.TRIANGLES, undefined, 0, count);
    }

    // Draws all the cars: one call for every material of every model of car,
    // and one for every material of the wheels (shared by all the cars)
    drawCars(t: number, viewProjectionMatrix: Mat4): void {
        // Group the cars by model
        const groups: Car[][] = CAR_MODELS.map(() => []);
        for (const car of this.cars.values()) {
            groups[car.model].push(car);
        }

        // Four wheels for every car
        const wheelWorlds = new Float32Array(16 * 4 * this.cars.size);
        let wheelCount = 0;

        groups.forEach((group, m) => {
            const worlds = new Float32Array(16 * group.length);

            group.forEach((car, i) => {
                const body = carMatrix(car.pos, car.heading, MODEL_SCALE);
                worlds.set(body, 16 * i);

                // The wheels roll as the car advances: angle = distance / radius
                const roll = (car.distance + t * car.stepLength) / WHEEL_RADIUS;
                for (const wheel of this.wheels[m]) {
                    wheelWorlds.set(wheelMatrix(body, wheel.matrix, wheel.rollSign * roll), 16 * wheelCount);
                    wheelCount++;
                }
            });

            // Body, every material with its own color (the paint is the one of the car)
            for (const part of this.carParts[m]) {
                const colors = new Float32Array(4 * group.length);
                group.forEach((car, i) => {
                    colors.set(part.material === PAINT_MATERIAL ? car.paint : part.color, 4 * i);
                });
                this.drawInstanced(part.name, worlds, colors, group.length, viewProjectionMatrix);
            }
        });

        for (const part of this.wheelParts) {
            const colors = new Float32Array(4 * wheelCount);
            for (let i = 0; i < wheelCount; i++) {
                colors.set(part.color, 4 * i);
            }
            this.drawInstanced(part.name, wheelWorlds, colors, wheelCount, viewProjectionMatrix);
        }
    }

    // In the test of many cars, shows the frames per second every second
    countFrames(deltaTime: number): void {
        if (this.stress === null) {
            return;
        }
        this.frames++;
        this.frameTime += deltaTime;
        if (this.frameTime >= 1000) {
            console.log(`Stress test: ${this.cars.size} cars, ` +
                        `${Math.round(this.frames * 1000 / this.frameTime)} FPS`);
            this.frames = 0;
            this.frameTime = 0;
        }
    }

    protected render(deltaTime: number): void {
        const { gl } = this;

        // Keep the canvas at the real size of the screen, so it is not blurry
        twgl.resizeCanvasToDisplaySize(gl.canvas as HTMLCanvasElement, window.devicePixelRatio);
        gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);

        // Ask for the next step of the simulation after the delay
        if (this.running && !this.waiting) {
            this.elapsed += deltaTime;
            if (this.elapsed >= this.updateDelay) {
                this.requestStep();
            }
        }

        // Move the cars smoothly from the previous cell to the new one
        const t = this.running ? Math.min(this.elapsed / this.updateDelay, 1) : 1;
        for (const car of this.cars.values()) {
            car.pos[0] = car.from[0] + (car.to[0] - car.from[0]) * t;
            car.pos[1] = car.from[1] + (car.to[1] - car.from[1]) * t;
            car.pos[2] = car.from[2] + (car.to[2] - car.from[2]) * t;
        }

        // Clear the canvas
        gl.clearColor(0.10, 0.10, 0.12, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

        // Tell webgl to cull faces
        gl.enable(gl.CULL_FACE);
        gl.enable(gl.DEPTH_TEST);

        // Check for camera keys and update the camera position
        this.camera.checkKeys();
        const viewProjectionMatrix = this.camera.setupViewProjection(gl);

        // The map is already in its place, so it needs no transformation
        for (const shape of this.staticShapes) {
            this.drawTransformed(shape.name, shape.color, IDENTITY, viewProjectionMatrix);
        }
        for (const object of this.cityObjects) {
            this.prepareObject(object, viewProjectionMatrix);
        }
        this.drawCars(t, viewProjectionMatrix);

        this.countFrames(deltaTime);
    }

    // No controls yet
    setupUI(): void {
    }
}

/*
 * Main function to initialize the WebGL context and create the scene.
 */
async function main(): Promise<void> {
    const canvas = document.querySelector('canvas');
    if (!canvas) {
        throw new Error('No canvas element found in the document');
    }

    const gl = canvas.getContext('webgl2');
    if (!gl) {
        throw new Error('WebGL2 is not supported by this browser');
    }

    // Load the models of the cars before creating the scene
    const wheelModel = await loadObj('/models/rueda8bit.obj');
    const carModels: ObjPart[][] = [];
    for (const model of CAR_MODELS) {
        carModels.push(await loadObj(`/models/${model.file}_sinruedas.obj`));
    }

    // Start a new run of the simulation and get the map of the city
    const state = await resetCity();
    const city = await getCityMap();
    if (state === null || city === null) {
        throw new Error('Could not connect to the server. Is the backend running?');
    }
    console.log(`Map ${city.mapName}: ${city.width} x ${city.height}, run ${state.runId}`);

    // To test many cars, open the page with ?stress=250 at the end of the address
    const stressCount = Number(new URLSearchParams(window.location.search).get('stress'));

    const scene = new CityScene(gl, city, carModels, wheelModel, state, stressCount);
    scene.setupUI();
    scene.draw(0);
}

main();
