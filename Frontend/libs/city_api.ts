/*
 * I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in writing this code.
 * Claude helped with ideas, suggestions on how to implement the features, and drafts of the
 * code, which I then reviewed, ran and tested myself (type check and browser tests) before
 * adding it to the project. - Ariel Pulver (A01786822)
 */
/*
 * Functions to connect to the Flask server of the city simulation.
 * The server sends the map once, and then the state of the simulation
 * (cars and traffic lights) after every step.
 */

'use strict';

// Define the city server URI
const city_server_uri = "http://localhost:8585/";

// A cell of the map. The z coordinate counts from the bottom of the map file.
export type MapCell = {
    x: number;
    z: number;
    type: string;
    dir?: string;
    id?: string;
};

export type CityMap = {
    mapName: string;
    width: number;
    height: number;
    cells: MapCell[];
};

export type CarState = {
    id: string;
    x: number;
    z: number;
};

export type LightState = {
    id: string;
    state: 'green' | 'red';
};

export type CityState = {
    mapName: string;
    runId: string;
    step: number;
    running: boolean;
    cars: CarState[];
    trafficLights: LightState[];
    completedTrips: number;
    arrivals?: CarState[];
};

/* FUNCTIONS FOR THE INTERACTION WITH THE FLASK SERVER */

/*
 * Starts a new run of the simulation and gets its first state.
 */
export async function resetCity(): Promise<CityState | null> {
    try {
        // Send a POST request to the server to restart the simulation
        const response = await fetch(city_server_uri + "api/reset", {
            method: 'POST',
        });

        // Check if the response was successful
        if (response.ok) {
            return await response.json();
        }
        console.log("Reset failed, status:", response.status);

    } catch (error) {
        // Log any errors that occur during the request
        console.log(error);
    }
    return null;
}

/*
 * Gets the map of the city (roads, obstacles, destinations and traffic lights).
 */
export async function getCityMap(): Promise<CityMap | null> {
    try {
        const response = await fetch(city_server_uri + "api/map");

        if (response.ok) {
            return await response.json();
        }
        console.log("Map failed, status:", response.status);

    } catch (error) {
        console.log(error);
    }
    return null;
}

/*
 * Advances the simulation one step and gets the new state.
 * The run id tells the server which run of the simulation is being advanced.
 */
export async function stepCity(runId: string): Promise<CityState | null> {
    try {
        const response = await fetch(city_server_uri + "api/step", {
            method: 'POST',
            headers: { 'Content-Type':'application/json' },
            body: JSON.stringify({ runId: runId })
        });

        if (response.ok) {
            return await response.json();
        }
        console.log("Step failed, status:", response.status);

    } catch (error) {
        console.log(error);
    }
    return null;
}
