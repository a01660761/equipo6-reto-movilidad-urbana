/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in writing this code.
 * Claude helped with ideas, suggestions on how to implement the features, and drafts of the
 * code, which I then reviewed, ran and tested myself (type check and browser tests) before
 * adding it to the project.
 * 
 * And I (Manuel) used ChatGPT-6.2 Sol to help me figure out how could I implement 
 * the step acceleration inside of our already available GUI. None of the code here was directly copied from ChatGPT-6.2 Sol nor was it directly generated 
 * and inserted by the AI; I reviewed and validated whatever it gave me, prior to adding it myself.
 */

/*
 * Scene of the city: draws the map (roads, obstacles, destinations and traffic lights) and the
 * cars, using the 8-bit models. The map and the state of the simulation come from the Flask
 * server. To draw many cars (100 to 250), the static parts of the map are merged in a few big
 * shapes, and all the cars of a model are drawn at once, using instances.
 */

'use strict';

import * as twgl from 'twgl-base.js';
import GUI from 'lil-gui';
import { M4, V3, type Mat4, type Vec3 } from '../libs/3d-lib';
import { Scene } from '../libs/scene_multi_shader.js';
import { type Color } from '../libs/color.ts';
import { Camera3D } from '../libs/camera3d.ts';
import { Light3D } from '../libs/light3d.ts';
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
import vsEmissiveGLSL from '../assets/shaders/vs_emissive.glsl?raw';
import fsEmissiveGLSL from '../assets/shaders/fs_emissive.glsl?raw';
import vsSkyGLSL from '../assets/shaders/vs_sky.glsl?raw';
import fsSkyGLSL from '../assets/shaders/fs_sky.glsl?raw';

// // Each direction has a slightly different tint, to check the orientation
// const ROAD_COLORS: Record<string, Color> = {
//     Right: [0.28, 0.30, 0.38, 1],
//     Left: [0.38, 0.30, 0.28, 1],
//     Up: [0.28, 0.38, 0.30, 1],
//     Down: [0.38, 0.36, 0.26, 1],
// };

const ROAD_COLOR: Color = [0.30, 0.30, 0.30, 1];

// const ROAD_DEFAULT: Color = [0.30, 0.30, 0.30, 1];
// Three kinds of buildings, every kind with three colors to choose from
const HOUSE_COLORS: Color[] = [[0.78, 0.70, 0.55, 1], [0.70, 0.55, 0.45, 1], [0.85, 0.80, 0.65, 1]];
const TOWER_COLORS: Color[] = [[0.42, 0.48, 0.58, 1], [0.35, 0.55, 0.62, 1], [0.55, 0.58, 0.62, 1]];
const STEPPED_COLORS: Color[] = [[0.62, 0.40, 0.33, 1], [0.70, 0.35, 0.30, 1], [0.60, 0.45, 0.30, 1]];
const ROOF_COLOR: Color = [0.45, 0.22, 0.18, 1];
const DESTINATION_COLOR: Color = [0.20, 0.50, 0.90, 1];
const POST_COLOR: Color = [0.20, 0.20, 0.20, 1];
const LAMP_COLOR: Color = [0.95, 0.80, 0.10, 1];
// The box of the traffic light is black, only its top face has the light
const HOUSING_COLOR: Color = [0.04, 0.04, 0.04, 1];
const GREEN: Color = [0.10, 0.80, 0.20, 1];
const RED: Color = [0.90, 0.15, 0.10, 1];
// A green or red traffic light is a point light that lights the surfaces near it, up to its
// radius. It has a lamp on its top face and another on its bottom face: two point lights
const POINT_LIGHT_RADIUS = 3.0;
const POINT_LIGHT_HEIGHTS = [1.7, 1.1];
const POINT_LIGHT_INTENSITY = 1.0;
// Height of the top lamp and of the bottom lamp (the black box goes from 1.2 to 1.6)
const LAMP_HEIGHTS = [1.61, 1.19];
const LAMP_SIZE: Vec3 = V3.create(0.4, 0.02, 0.4);

// Every box has 24 vertices: this many boxes stay under the limit of 65535 vertices
const MAX_BOXES = 2500;
const IDENTITY: Mat4 = M4.identity();

// Lines on the roads: dashed white between lanes with the same way, double yellow if opposite
const LINE_WHITE: Color = [0.92, 0.92, 0.92, 1];
const LINE_YELLOW: Color = [0.95, 0.80, 0.10, 1];
// The lines are thin boxes on top of the road (the top of the road is at 0.05)
const LINE_Y = 0.055;
const LINE_HEIGHT = 0.01;
const DASH_LENGTH = 0.5;
const DASH_WIDTH = 0.06;
const YELLOW_WIDTH = 0.035;

// Models of the cars (files in public/models). The front of the car is +x, and the wheels are
// at x = front and x = rear, z = +-WHEEL_SIDE, with a radius of 0.75.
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

// Light (Phong model) and sky at night and at day: the city changes slowly from one to the other.
// The light position is relative to the center of the map, so it works with any map size.
// Night: a low sun to one side, cold dark ambient light, dark sky with stars
const NIGHT = {
    lightOffset: V3.create(65.3, 22.6, 82),
    ambient: [0.149, 0.161, 0.231, 1],
    diffuse: [0.969, 0.816, 0.690, 1],
    specular: [0.082, 0.090, 0.176, 1],
    shininess: 24,                  // How small and sharp the bright spots are
    sky: [0.02, 0.02, 0.06],        // Color of the sky at the top
};
// Day: high white sun, blue sky and clouds (a first try, to adjust with the panel)
const DAY = {
    lightOffset: V3.create(20, 60, -20),
    ambient: [0.45, 0.50, 0.60, 1],
    diffuse: [1.00, 0.96, 0.88, 1],
    specular: [0.40, 0.40, 0.40, 1],
    shininess: 24,
    sky: [0.25, 0.52, 0.92],
};
// Seconds of the whole cycle: night, day, and night again
const CYCLE_SECONDS = 30;

// Mix two numbers: gives a when t is 0, and b when t is 1
function mix(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

// A car of the simulation. In the scene, the front of the car is the +z direction.
type Car = {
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

// A lamp of a traffic light: its place in the scene and its color
type Lamp = {
    x: number;
    z: number;
    color: Color;
};

// Number of point lights of a map: two per traffic light (no fixed maximum, so none is left dark)
function countPointLights(city: CityMap): number {
    const trafficLights = city.cells.filter(cell => cell.type === 'trafficLight').length;
    return Math.max(1, trafficLights * POINT_LIGHT_HEIGHTS.length);
}

// Writes the size of the point light arrays (MAX_POINT_LIGHTS) in the code of the fragment shader
function withPointLights(source: string, count: number): string {
    return source.replace(/const int MAX_POINT_LIGHTS = \d+;/, `const int MAX_POINT_LIGHTS = ${count};`);
}

// Shows a message of the state of the simulation in the page (if the page has the place for it)
function showSimulationStatus(message: string): void {
    const status = document.querySelector('#simulation-status');
    if (status) {
        status.textContent = message;
    }
}

class CityScene extends Scene {

    // Values that can be changed with the panel of the page
    settings = {
        cycle: true,
        ambience: 'night',
        shininess: NIGHT.shininess,
        pointRadius: POINT_LIGHT_RADIUS,
        pointIntensity: POINT_LIGHT_INTENSITY,
    };

    camera: Camera3D;
    light: Light3D;
    // How much day there is now: 0 is the night, 1 is the day. And the time
    // of the cycle in seconds (0 is the night, half of the cycle is the day)
    daylight: number = 0;
    cycleTime: number = 0;
    city: CityMap;
    // The lamp of each traffic light, by id (to change its color)
    lamps: Map<string, Lamp> = new Map();
    // Positions and colors of the point lights sent to the shaders (3 numbers each)
    maxPointLights: number = 0;
    pointPositions: Float32Array = new Float32Array(0);
    pointColors: Float32Array = new Float32Array(0);
    // The road cells by position, to paint the lines between lanes
    roads: Map<string, MapCell> = new Map();
    // The static boxes of the map, grouped by color, and the shapes made from them
    staticBoxes: Map<string, { color: Color, boxes: Box[] }> = new Map();
    staticShapes: { name: string, color: Color }[] = [];
    // The cars in the scene, by id
    cars: Map<string, Car> = new Map();
    // The cars that arrive at their destination in the current step (they are removed after the animation)
    arrivingCars: Set<string> = new Set();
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

    // Time in seconds, to move the clouds
    skyTime: number = 0;

    // Time since the last update (in milliseconds)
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
            flat: {vs: vsFlatGLSL, fs: withPointLights(fsFlatGLSL, countPointLights(city))},
            instanced: {vs: vsInstancedGLSL, fs: withPointLights(fsInstancedGLSL, countPointLights(city))},
            emissive: {vs: vsEmissiveGLSL, fs: fsEmissiveGLSL},
            sky: {vs: vsSkyGLSL, fs: fsSkyGLSL},
        });

        this.city = city;
        this.maxPointLights = countPointLights(city);
        this.pointPositions = new Float32Array(3 * this.maxPointLights);
        this.pointColors = new Float32Array(3 * this.maxPointLights);
        const centerX = (city.width - 1) / 2;
        const centerZ = (city.height - 1) / 2;

        // Camera looking at the center of the map
        this.camera = new Camera3D(
            0,                                          // ID
            Math.max(city.width, city.height) * 1.3,    // Distance to target
            0,                                          // Azimut
            1.2,                                        // Elevation
            [0, 0, 10],
            [centerX, 0, centerZ]);
        this.camera.setupControls();

        // The light of the city, with the values of the night
        this.light = new Light3D(0, [0, 0, 0], [0, 0, 0, 1], [0, 0, 0, 1], [0, 0, 0, 1]);
        this.applyDaylight(0);

        // Base shape for the lamps of the traffic lights. They show their own
        // color, without light, like a lamp that emits light
        this.addObject('cube', 'emissive', cubeFaceColors(0.5), [1, 1, 1, 1]);

        // Every part of the models of the cars is an object of the scene
        this.wheelParts = this.addModel('wheel', wheelModel);
        carModels.forEach((model, i) => {
            this.carParts.push(this.addModel(`car${i}`, model));
            this.wheels.push(this.createWheels(CAR_MODELS[i]));
        });

        // The map is merged in a few shapes
        for (const cell of city.cells) {
            if (cell.type === 'road') {
                this.roads.set(`${cell.x}_${cell.z}`, cell);
            }
        }
        for (const cell of city.cells) {
            this.buildCell(cell);
        }
        this.buildStatic();

        // Every point light uses two of the uniforms of the graphics card (position and color)
        const maxUniforms = gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number;
        if (2 * this.maxPointLights + 40 > maxUniforms) {
            console.warn(`The map has ${this.maxPointLights} point lights, too many for this graphics card`);
        }

        if (stressCount > 0) {
            this.stress = new StressCars(city, stressCount);
        }

        // Show the first state of the simulation
        this.applyState(state);
    }

    // Adds the parts of a model as objects of the scene, drawn with instances (a matrix and a color per copy)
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

    // The fixed matrix of the four wheels of a model. The wheel has its axis along x with the rim
    // towards +x, so it is turned 90 degrees to put the rim outside. The roll is opposite on each side.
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

    // Sets the light for a moment of the day: 0 is night, 1 is day, and in between mixes the two ambiences
    applyDaylight(daylight: number): void {
        this.daylight = daylight;
        this.light.position.x = (this.city.width - 1) / 2 + mix(NIGHT.lightOffset[0], DAY.lightOffset[0], daylight);
        this.light.position.y = mix(NIGHT.lightOffset[1], DAY.lightOffset[1], daylight);
        this.light.position.z = (this.city.height - 1) / 2 + mix(NIGHT.lightOffset[2], DAY.lightOffset[2], daylight);
        for (let i = 0; i < 4; i++) {
            this.light.ambient[i] = mix(NIGHT.ambient[i], DAY.ambient[i], daylight);
            this.light.diffuse[i] = mix(NIGHT.diffuse[i], DAY.diffuse[i], daylight);
            this.light.specular[i] = mix(NIGHT.specular[i], DAY.specular[i], daylight);
        }
        this.settings.shininess = mix(NIGHT.shininess, DAY.shininess, daylight);
    }

    // Draws the sky: one big triangle over the screen; the shader paints the sky and the clouds
    drawSky(viewProjectionMatrix: Mat4): void {
        const { gl } = this;
        const program = this.programs.get('sky');
        if (program === undefined) {
            return;
        }
        const center = V3.create((this.city.width - 1) / 2, 0, (this.city.height - 1) / 2);
        // The color of the sky changes from the night to the day
        const sky = NIGHT.sky.map((value, i) => mix(value, DAY.sky[i], this.daylight));

        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.useProgram(program.program);
        twgl.setUniforms(program, {
            u_inverseViewProjection: M4.inverse(viewProjectionMatrix),
            u_cameraPosition: this.camera.posArray,
            u_sunDirection: V3.normalize(V3.subtract(this.light.posArray, center)),
            u_skyColor: sky,
            u_daylight: this.daylight,
            u_time: this.skyTime,
        });
        gl.bindVertexArray(null);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.CULL_FACE);
    }

    // The server sends z counting from the bottom of the map file.
    // Flip it back, so the 3D city looks like the map file.
    sceneZ(z: number): number {
        return this.city.height - 1 - z;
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

    // Paints the line between a road cell and the next lane (in z for left/right cells, in x for up/down)
    buildMarkings(cell: MapCell, x: number, z: number): void {
        const isHorizontal = (dir?: string) => dir === 'Left' || dir === 'Right';
        const isVertical = (dir?: string) => dir === 'Up' || dir === 'Down';
        const horizontal = isHorizontal(cell.dir);
        if (!horizontal && !isVertical(cell.dir)) {
            return;
        }

        const next = horizontal
            ? this.roads.get(`${cell.x}_${cell.z + 1}`)
            : this.roads.get(`${cell.x + 1}_${cell.z}`);
        // A corner or a crossing has no line
        if (next === undefined || !(horizontal ? isHorizontal(next.dir) : isVertical(next.dir))) {
            return;
        }

        // The line is on the edge between the two cells; the offset moves it across the road
        const lineX = horizontal ? x : x + 0.5;
        const lineZ = horizontal ? z - 0.5 : z;
        const line = (color: Color, offset: number, length: number, width: number): void => {
            if (horizontal) {
                this.addBox(color, lineX, LINE_Y, lineZ + offset, length, LINE_HEIGHT, width);
            } else {
                this.addBox(color, lineX + offset, LINE_Y, lineZ, width, LINE_HEIGHT, length);
            }
        };

        if (next.dir === cell.dir) {
            // Same way: one short white dash in the middle of the cell
            line(LINE_WHITE, 0, DASH_LENGTH, DASH_WIDTH);
        } else {
            // Opposite ways: two yellow lines along the whole cell
            line(LINE_YELLOW, -YELLOW_WIDTH, 1, YELLOW_WIDTH);
            line(LINE_YELLOW, YELLOW_WIDTH, 1, YELLOW_WIDTH);
        }
    }

    // Makes a color lighter, for the upper levels of a building
    lighter(color: Color, amount: number): Color {
        return [
            Math.min(color[0] * amount, 1),
            Math.min(color[1] * amount, 1),
            Math.min(color[2] * amount, 1),
            color[3],
        ];
    }

    // Builds a house with a roof, a tall tower or a three-level building. The kind, size and
    // color depend only on the position, so each building is always the same one.
    buildBuilding(cellX: number, cellZ: number, x: number, z: number): void {
        // Mix the position to get a number, and take different parts of it
        let hash = Math.imul(cellX, 73856093) ^ Math.imul(cellZ, 19349663);
        hash = Math.imul(hash ^ (hash >>> 15), 2246822519);
        hash = (hash ^ (hash >>> 13)) >>> 0;

        const kind = hash % 3;
        const colorNumber = (hash >>> 4) % 3;
        const sizeNumber = (hash >>> 8) % 4;       // 0, 1, 2 or 3
        const widthNumber = (hash >>> 12) % 3;     // 0, 1 or 2

        if (kind === 0) {
            // House: a low block with a small roof on top
            const height = 0.5 + sizeNumber * 0.1;
            this.addBox(HOUSE_COLORS[colorNumber], x, height / 2 - 0.05, z, 0.9, height, 0.9);
            this.addBox(ROOF_COLOR, x, height - 0.05 + 0.1, z, 0.7, 0.2, 0.7);

        } else if (kind === 1) {
            // Tower: tall and narrow, the height and the width change
            const height = 1.2 + sizeNumber * 0.3;
            const width = 0.6 + widthNumber * 0.1;
            this.addBox(TOWER_COLORS[colorNumber], x, height / 2 - 0.05, z, width, height, width);

        } else {
            // Three levels, every one smaller and lighter than the one below
            const base = STEPPED_COLORS[colorNumber];
            this.addBox(base, x, 0.25, z, 0.9, 0.6, 0.9);
            this.addBox(this.lighter(base, 1.15), x, 0.8, z, 0.65, 0.5, 0.65);
            this.addBox(this.lighter(base, 1.3), x, 1.25, z, 0.4, 0.4 + sizeNumber * 0.1, 0.4);
        }
    }

    buildCell(cell: MapCell): void {
        const x = cell.x;
        const z = this.sceneZ(cell.z);

        if (cell.type === 'road') {
            this.addBox(ROAD_COLOR, x, 0, z, 1, 0.1, 1);
            // this.addBox(ROAD_COLORS[cell.dir ?? ''] ?? ROAD_DEFAULT, x, 0, z, 1, 0.1, 1);
            this.buildMarkings(cell, x, z);

        } else if (cell.type === 'obstacle') {
            this.buildBuilding(cell.x, cell.z, x, z);

        } else if (cell.type === 'destination') {
            this.addBox(DESTINATION_COLOR, x, 0, z, 1, 0.1, 1);

        } else if (cell.type === 'trafficLight') {
            // Road below, a post, and the black box (1.2 to 1.6). The lamps are drawn in render
            this.addBox(ROAD_COLOR, x, 0, z, 1, 0.1, 1);
            // this.addBox(ROAD_DEFAULT, x, 0, z, 1, 0.1, 1);
            this.addBox(POST_COLOR, x, 0.6, z, 0.2, 1.2, 0.2);
            this.addBox(HOUSING_COLOR, x, 1.4, z, 0.5, 0.4, 0.5);
            this.lamps.set(cell.id ?? `lamp_${x}_${z}`, { x: x, z: z, color: LAMP_COLOR });
        }
    }

    // Updates the scene with the state of the simulation
    applyState(state: CityState): void {
        this.runId = state.runId;
        // With the test of many cars the fake cars keep moving
        this.running = state.running || this.stress !== null;

        // The cars that arrive in this step still move to their destination before they disappear
        const arrivals = state.arrivals ?? [];
        this.arrivingCars = new Set(arrivals.map(car => car.id));

        // The cars of the server, the arriving ones, and the fake ones for the test
        const fakeCars = this.stress === null ? [] : this.stress.advance();
        const cars = [...state.cars, ...fakeCars, ...arrivals];

        // Create the new cars and set where the existing ones have to go
        const present = new Set<string>();
        for (const car of cars) {
            const existing = this.cars.get(car.id);
            // A car that arrives and is not in the scene yet is not shown
            if (this.arrivingCars.has(car.id) && existing === undefined) {
                continue;
            }

            present.add(car.id);

            const target: Vec3 = V3.create(car.x, GROUND, this.sceneZ(car.z));

            if (existing === undefined) {
                // A new car appears directly in its cell
                this.cars.set(car.id, {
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
            showSimulationStatus('The simulation has been stopped; Check Backend and reload the page.');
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
        const uniforms = {
            u_world: transforms,
            u_worldViewProjection: M4.multiply(viewProjectionMatrix, transforms),
            // The matrix to be used for normal transformations
            u_worldInverseTransform: M4.transpose(M4.inverse(transforms)),
            u_color: color,
        };

        this.drawObject(shape, uniforms);
    }

    // Draws many copies of a shape with one call; each has its own matrix and color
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

    // Draws all the cars: one call per material of each model, and one per material of the wheels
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

        // Change slowly from the night to the day and back
        if (this.settings.cycle) {
            this.cycleTime = (this.cycleTime + deltaTime / 1000) % CYCLE_SECONDS;
            this.applyDaylight(0.5 - 0.5 * Math.cos(2 * Math.PI * this.cycleTime / CYCLE_SECONDS));
        }

        // Clear the canvas (the sky is drawn over it)
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

        // Tell webgl to cull faces
        gl.enable(gl.CULL_FACE);
        gl.enable(gl.DEPTH_TEST);

        // Check for camera keys and update the camera position
        this.camera.checkKeys();
        const viewProjectionMatrix = this.camera.setupViewProjection(gl);

        // The green and red traffic lights are point lights
        let pointCount = 0;
        for (const lamp of this.lamps.values()) {
            if (lamp.color === LAMP_COLOR) {
                continue;
            }
            for (const height of POINT_LIGHT_HEIGHTS) {
                if (pointCount >= this.maxPointLights) {
                    break;
                }
                this.pointPositions.set([lamp.x, height, lamp.z], 3 * pointCount);
                this.pointColors.set([
                    lamp.color[0] * this.settings.pointIntensity,
                    lamp.color[1] * this.settings.pointIntensity,
                    lamp.color[2] * this.settings.pointIntensity,
                ], 3 * pointCount);
                pointCount++;
            }
        }

        // The lights and the camera position are the same for all the shapes
        const lightUniforms = {
            u_lightWorldPosition: this.light.posArray,
            u_viewWorldPosition: this.camera.posArray,
            u_ambientLight: this.light.ambient,
            u_diffuseLight: this.light.diffuse,
            u_specularLight: this.light.specular,
            u_shininess: this.settings.shininess,
            u_pointLightCount: pointCount,
            u_pointLightPosition: this.pointPositions,
            u_pointLightColor: this.pointColors,
            u_pointLightRadius: this.settings.pointRadius,
        };
        for (const program of this.programs.values()) {
            gl.useProgram(program.program);
            twgl.setUniforms(program, lightUniforms);
        }

        this.skyTime += deltaTime / 1000;
        this.drawSky(viewProjectionMatrix);

        // The map is already in its place, so it needs no transformation
        for (const shape of this.staticShapes) {
            this.drawTransformed(shape.name, shape.color, IDENTITY, viewProjectionMatrix);
        }
        // The lamps of the traffic lights: a flat cube on the top and another one on the bottom
        for (const lamp of this.lamps.values()) {
            for (const height of LAMP_HEIGHTS) {
                const world: Mat4 = M4.multiply(M4.translation(V3.create(lamp.x, height, lamp.z)), M4.scale(LAMP_SIZE));
                this.drawTransformed('cube', lamp.color, world, viewProjectionMatrix);
            }
        }
        this.drawCars(t, viewProjectionMatrix);

        // Remove the cars that arrived at their destination, once their animation is complete
        if (t >= 1) {
            for (const id of this.arrivingCars) {
                this.cars.delete(id);
            }
            this.arrivingCars.clear();
        }

        this.countFrames(deltaTime);
    }

    // Setup UI controls to change the lights of the city
    setupUI(): void {
        const gui = new GUI();
        const baseDelay = this.updateDelay;
        const simulationControls = { speed: 1 }; // 1 is normal speed, 5 is 5× faster and 0.5 is half speed

        gui.add(simulationControls, 'speed', 1, 5, 0.5)
            .name('Velocidad (×)')
            .onChange((speed: number) => {
                const delay = baseDelay / speed;
                this.elapsed *= delay / this.updateDelay; // keep the same progress in the current step
                this.updateDelay = delay;
            });

        // The city changes by itself from the night to the day and back.
        // This can be turned off to adjust the values of the light.
        gui.add(this.settings, 'cycle').name('auto day/night');

        // Go to the night or to the day by hand. The cycle goes on from there:
        // after the day it goes to the night, and after the night to the day.
        gui.add(this.settings, 'ambience', ['night', 'day'])
            .onChange((name: string) => {
                this.cycleTime = name === 'day' ? CYCLE_SECONDS / 2 : 0;
                this.applyDaylight(name === 'day' ? 1 : 0);
            });

        // Settings for the light of the sun
        const lightFolder = gui.addFolder('Light:');
        lightFolder.add(this.light.position, 'x', -150, 150).decimals(2).listen();
        lightFolder.add(this.light.position, 'y', 0, 100).decimals(2).listen();
        lightFolder.add(this.light.position, 'z', -150, 150).decimals(2).listen();
        lightFolder.addColor(this.light, 'ambient').listen();
        lightFolder.addColor(this.light, 'diffuse').listen();
        lightFolder.addColor(this.light, 'specular').listen();
        lightFolder.add(this.settings, 'shininess', 1, 200, 1).listen();

        // Settings for the lights of the traffic lights
        const trafficFolder = gui.addFolder('Traffic lights:');
        trafficFolder.add(this.settings, 'pointRadius', 0.5, 8).decimals(2);
        trafficFolder.add(this.settings, 'pointIntensity', 0, 4).decimals(2);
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
    showSimulationStatus('');
}

main().catch((error: unknown) => {
    console.error(error);
    showSimulationStatus('It was not possible to start the simulation. Check the console for details.');
});
