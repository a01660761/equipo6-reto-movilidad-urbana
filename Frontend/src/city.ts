/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in writing this code.
 * Claude helped with ideas, suggestions on how to implement the features, and drafts of the
 * code, which I then reviewed, ran and tested myself (type check and browser tests) before
 * adding it to the project. - Ariel Pulver (A01786822)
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
import GUI from 'lil-gui';
import { M4, V3, type Mat4, type Vec3 } from '../libs/3d-lib';
import { Scene } from '../libs/scene_multi_shader.js';
import { type Color } from '../libs/color.ts';
import { Object3DProgram } from '../libs/object3d_multi_shader.ts';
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
import vsStarsGLSL from '../assets/shaders/vs_stars.glsl?raw';
import fsStarsGLSL from '../assets/shaders/fs_stars.glsl?raw';
import vsEmissiveGLSL from '../assets/shaders/vs_emissive.glsl?raw';
import fsEmissiveGLSL from '../assets/shaders/fs_emissive.glsl?raw';

// Each direction has a slightly different tint, to check the orientation
const ROAD_COLORS: Record<string, Color> = {
    Right: [0.28, 0.30, 0.38, 1],
    Left: [0.38, 0.30, 0.28, 1],
    Up: [0.28, 0.38, 0.30, 1],
    Down: [0.38, 0.36, 0.26, 1],
};
const ROAD_DEFAULT: Color = [0.30, 0.30, 0.30, 1];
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
// A traffic light that is green or red is a point light: it lights the
// surfaces near it (the road, the buildings, the cars), up to its radius.
// The maximum must be the same as MAX_POINT_LIGHTS in the fragment shaders.
// The traffic light has a lamp on its top face and another one on its bottom
// face, so it has two point lights: one over it and one under it
const MAX_POINT_LIGHTS = 64;
const POINT_LIGHT_RADIUS = 3.0;
const POINT_LIGHT_HEIGHTS = [1.7, 1.1];
const POINT_LIGHT_INTENSITY = 1.0;
// Height of the top lamp and of the bottom lamp (the black box goes from 1.2 to 1.6)
const LAMP_HEIGHTS = [1.61, 1.19];

// Every box has 24 vertices, so a shape with this many boxes has less than
// 65535 vertices, the limit of the indices
const MAX_BOXES = 2500;
const IDENTITY: Mat4 = M4.identity();

// Lines painted on the roads: white and dashed between two lanes that go
// the same way, double yellow between two lanes that go opposite ways
const LINE_WHITE: Color = [0.92, 0.92, 0.92, 1];
const LINE_YELLOW: Color = [0.95, 0.80, 0.10, 1];
// The lines are thin boxes on top of the road (the top of the road is at 0.05)
const LINE_Y = 0.055;
const LINE_HEIGHT = 0.01;
const DASH_LENGTH = 0.5;
const DASH_WIDTH = 0.06;
const YELLOW_WIDTH = 0.035;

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

// Light of the city (Phong model), the sky and the stars: there are two
// ambiences, night and day. The position of the light is relative to the
// center of the map, so it works with any size of map.
type Ambience = {
    lightOffset: Vec3;
    ambient: Color;
    diffuse: Color;
    specular: Color;
    // How small and sharp the bright spots are (a higher number is a smaller spot)
    shininess: number;
    // Color of the sky behind the city, and if it has stars
    sky: Color;
    stars: boolean;
};
// Night: a low sun to one side, cold and dark ambient light, dark sky with stars
const NIGHT: Ambience = {
    lightOffset: V3.create(65.3, 22.6, 82),
    ambient: [0.149, 0.161, 0.231, 1],
    diffuse: [0.969, 0.816, 0.690, 1],
    specular: [0.082, 0.090, 0.176, 1],
    shininess: 24,
    sky: [0.02, 0.02, 0.06, 1],
    stars: true,
};
// Day: the sun is high and white, with a blue sky. These numbers are a first
// try, to be adjusted with the panel of the page.
const DAY: Ambience = {
    lightOffset: V3.create(20, 60, -20),
    ambient: [0.45, 0.50, 0.60, 1],
    diffuse: [1.00, 0.96, 0.88, 1],
    specular: [0.40, 0.40, 0.40, 1],
    shininess: 24,
    sky: [0.45, 0.70, 0.95, 1],
    stars: false,
};
const AMBIENCES: Record<string, Ambience> = { night: NIGHT, day: DAY };
// The stars are points far away from the city, all around it
const STAR_COUNT = 500;
const STAR_DISTANCE = 120;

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
        ambience: 'night',
        shininess: NIGHT.shininess,
        pointRadius: POINT_LIGHT_RADIUS,
        pointIntensity: POINT_LIGHT_INTENSITY,
    };

    camera: Camera3D;
    light: Light3D;
    // The ambience that is shown now (night or day)
    ambience: Ambience = NIGHT;
    city: CityMap;
    // The lamp of each traffic light, by id (to change its color)
    lamps: Map<string, Object3DProgram> = new Map();
    // Positions and colors of the point lights sent to the shaders (3 numbers each)
    pointPositions: Float32Array = new Float32Array(3 * MAX_POINT_LIGHTS);
    pointColors: Float32Array = new Float32Array(3 * MAX_POINT_LIGHTS);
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
            flat: {vs: vsFlatGLSL, fs: fsFlatGLSL},
            instanced: {vs: vsInstancedGLSL, fs: fsInstancedGLSL},
            stars: {vs: vsStarsGLSL, fs: fsStarsGLSL},
            emissive: {vs: vsEmissiveGLSL, fs: fsEmissiveGLSL},
        });

        this.city = city;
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
        this.applyAmbience(NIGHT);

        // The stars of the sky
        this.addObject('stars', 'stars', {
            a_position: { numComponents: 3, data: this.createStars(centerX, centerZ) },
        }, [1, 1, 1, 1]);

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

    // Sets the light, the sky and the stars of an ambience. The numbers are
    // copied, so changing them in the panel does not change the ambience.
    applyAmbience(ambience: Ambience): void {
        this.ambience = ambience;
        this.light.position.x = (this.city.width - 1) / 2 + ambience.lightOffset[0];
        this.light.position.y = ambience.lightOffset[1];
        this.light.position.z = (this.city.height - 1) / 2 + ambience.lightOffset[2];
        for (let i = 0; i < 4; i++) {
            this.light.ambient[i] = ambience.ambient[i];
            this.light.diffuse[i] = ambience.diffuse[i];
            this.light.specular[i] = ambience.specular[i];
        }
        this.settings.shininess = ambience.shininess;
    }

    // Random points on a big sphere around the center of the map. A simple
    // formula makes the random numbers, so the stars are the same every time.
    createStars(centerX: number, centerZ: number): Float32Array {
        const stars = new Float32Array(3 * STAR_COUNT);
        let seed = 12345;
        const random = (): number => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        for (let i = 0; i < STAR_COUNT; i++) {
            // A uniform direction on the sphere
            const y = 2 * random() - 1;
            const angle = 2 * Math.PI * random();
            const ring = Math.sqrt(1 - y * y);
            stars[3 * i] = centerX + STAR_DISTANCE * ring * Math.cos(angle);
            stars[3 * i + 1] = STAR_DISTANCE * y;
            stars[3 * i + 2] = centerZ + STAR_DISTANCE * ring * Math.sin(angle);
        }
        return stars;
    }

    // Draws the stars as points
    drawStars(viewProjectionMatrix: Mat4): void {
        const { gl } = this;
        const object = this.getObject('stars');
        gl.useProgram(object.programInfo.program);
        twgl.setUniforms(object.programInfo, { u_viewProjection: viewProjectionMatrix });
        gl.bindVertexArray(object.vao);
        twgl.drawBufferInfo(gl, object.bufferInfo, gl.POINTS);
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

    // Paints the line between a road cell and the next lane beside it.
    // Cells that go left or right have the next lane in z, and cells that go
    // up or down have it in x. Every pair of lanes is checked only once.
    buildMarkings(cell: MapCell, x: number, z: number): void {
        const horizontal = cell.dir === 'Left' || cell.dir === 'Right';
        const vertical = cell.dir === 'Up' || cell.dir === 'Down';
        if (!horizontal && !vertical) {
            return;
        }

        const next = horizontal
            ? this.roads.get(`${cell.x}_${cell.z + 1}`)
            : this.roads.get(`${cell.x + 1}_${cell.z}`);
        if (next === undefined) {
            return;
        }
        // A corner or a crossing has no line
        const nextHorizontal = next.dir === 'Left' || next.dir === 'Right';
        const nextVertical = next.dir === 'Up' || next.dir === 'Down';
        if ((horizontal && !nextHorizontal) || (vertical && !nextVertical)) {
            return;
        }

        // The line is in the edge between the two cells
        const lineX = horizontal ? x : x + 0.5;
        const lineZ = horizontal ? z - 0.5 : z;

        if (next.dir === cell.dir) {
            // Same way: one short white dash in the middle of the cell
            if (horizontal) {
                this.addBox(LINE_WHITE, lineX, LINE_Y, lineZ, DASH_LENGTH, LINE_HEIGHT, DASH_WIDTH);
            } else {
                this.addBox(LINE_WHITE, lineX, LINE_Y, lineZ, DASH_WIDTH, LINE_HEIGHT, DASH_LENGTH);
            }
        } else {
            // Opposite ways: two yellow lines along the whole cell
            for (const side of [-1, 1]) {
                if (horizontal) {
                    this.addBox(LINE_YELLOW, lineX, LINE_Y, lineZ + side * YELLOW_WIDTH, 1, LINE_HEIGHT, YELLOW_WIDTH);
                } else {
                    this.addBox(LINE_YELLOW, lineX + side * YELLOW_WIDTH, LINE_Y, lineZ, YELLOW_WIDTH, LINE_HEIGHT, 1);
                }
            }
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

    // Builds one of three kinds of buildings: a house with a roof, a tall
    // tower, or a building with three levels. The kind, the size and the color
    // depend only on the position in the map, so every building is always
    // the same one and the kinds are mixed in different places.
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
            this.addBox(ROAD_COLORS[cell.dir ?? ''] ?? ROAD_DEFAULT, x, 0, z, 1, 0.1, 1);
            this.buildMarkings(cell, x, z);

        } else if (cell.type === 'obstacle') {
            this.buildBuilding(cell.x, cell.z, x, z);

        } else if (cell.type === 'destination') {
            this.addBox(DESTINATION_COLOR, x, 0, z, 1, 0.1, 1);

        } else if (cell.type === 'trafficLight') {
            // Road below, a post and the box of the light on top (only its top face changes)
            this.addBox(ROAD_DEFAULT, x, 0, z, 1, 0.1, 1);
            this.addBox(POST_COLOR, x, 0.6, z, 0.2, 1.2, 0.2);
            // The black box (from 1.2 to 1.6), and a thin face on its top that is
            // the light: it changes to green or red (the bottom face is drawn in render)
            this.addBox(HOUSING_COLOR, x, 1.4, z, 0.5, 0.4, 0.5);
            const name = `lamp_${x}_${z}`;
            const lamp = this.duplicateObject(name, 'cube', LAMP_COLOR);
            lamp.setPosition(x, LAMP_HEIGHTS[0], z);
            lamp.transforms.s = { x: 0.4, y: 0.02, z: 0.4 };
            this.lamps.set(cell.id ?? name, lamp);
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
        const sky = this.ambience.sky;
        gl.clearColor(sky[0], sky[1], sky[2], sky[3]);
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
                if (pointCount >= MAX_POINT_LIGHTS) {
                    break;
                }
                this.pointPositions.set([lamp.posArray[0], height, lamp.posArray[2]], 3 * pointCount);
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

        if (this.ambience.stars) {
            this.drawStars(viewProjectionMatrix);
        }

        // The map is already in its place, so it needs no transformation
        for (const shape of this.staticShapes) {
            this.drawTransformed(shape.name, shape.color, IDENTITY, viewProjectionMatrix);
        }
        // The lamps of the traffic lights: a flat cube on the top and another one on the bottom
        for (const lamp of this.lamps.values()) {
            for (const height of LAMP_HEIGHTS) {
                const position = V3.create(lamp.posArray[0], height, lamp.posArray[2]);
                const world: Mat4 = M4.multiply(M4.translation(position), M4.scale(lamp.scaArray));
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

        // Choose the night or the day, and show its values in the panel
        gui.add(this.settings, 'ambience', Object.keys(AMBIENCES))
            .onChange((name: string) => {
                this.applyAmbience(AMBIENCES[name]);
                gui.controllersRecursive().forEach(controller => controller.updateDisplay());
            });

        // Settings for the light of the sun
        const lightFolder = gui.addFolder('Light:');
        lightFolder.add(this.light.position, 'x', -150, 150).decimals(2);
        lightFolder.add(this.light.position, 'y', 0, 100).decimals(2);
        lightFolder.add(this.light.position, 'z', -150, 150).decimals(2);
        lightFolder.addColor(this.light, 'ambient');
        lightFolder.addColor(this.light, 'diffuse');
        lightFolder.addColor(this.light, 'specular');
        lightFolder.add(this.settings, 'shininess', 1, 200, 1);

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
