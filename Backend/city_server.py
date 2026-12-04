# TC2008B. Sistemas Multiagentes y Gráficas Computacionales
# Python Flask server to interact with WebGL.
# Octavio Navarro. 2024

"""
I used ChatGPT-6.2 Sol for assistance and guidance in writing this code. Mainly for ideas and suggestions 
on how to implement certain features, as well as explanations of certain concepts I didn't fully 
understand. None of the code here was directly copied from ChatGPT-6.2 Sol nor was it directly generated 
and inserted by the AI; I reviewed and validated whatever it gave me, prior to adding it myself.
"""

import os
import requests
from flask import Flask, request, jsonify
from flask_cors import CORS, cross_origin
from traffic_base.agent import *
from traffic_base.model import CityModel
from threading import Lock # used to ensure that the model is not updated while it is being accessed by another thread

# Size of the board:
number_agents = 10
width = 28
height = 28
cityModel = None
currentStep = 0
simulation_lock = Lock() # set as locked by default

# This application will be used to interact with WebGL
app = Flask("Traffic example")
cors = CORS(app, origins=["http://localhost"])


# This route will be used to send the parameters of the simulation to the server.
# The servers expects a POST request with the parameters in a.json.
@app.route("/init", methods=["GET", "POST"])
@cross_origin()
def initModel():
    global currentStep, cityModel, number_agents, width, height

    if request.method == "POST":
        try:
            number_agents = int(request.json.get("NAgents"))
            width = int(request.json.get("width"))
            height = int(request.json.get("height"))
            currentStep = 0

        except Exception as e:
            print(e)
            return jsonify({"message": "Error initializing the model"}), 500

    print(f"Model parameters:{number_agents, width, height}")

    # Create the model using the parameters sent by the application
    cityModel = CityModel(number_agents)

    # Return a message to saying that the model was created successfully
    return jsonify(
        {"message": f"Parameters recieved, model initiated.\nSize: {width}x{height}"}
    )

# this new route gets the map from the model and sends it to WebGL via a JSON
@app.get("/api/map")
@cross_origin()
def get_city_map():
    model = cityModel
    if model is None:
        return jsonify({"error": "The simulation has not been initialized."}), 409

    cells = []
    for cell in model.grid.all_cells:
        x, z = cell.coordinate # uses z instead of y to match the 3D coordinate system used in WebGL
        for agent in cell.agents:
            if isinstance(agent, Road):
                tile = {"type": "road", "dir": agent.direction} # define the tile as a road with the direction of the road
            elif isinstance(agent, Obstacle):
                tile = {"type": "obstacle"}
            elif isinstance(agent, Destination):
                tile = {"type": "destination"}
            elif isinstance(agent, Traffic_Light):
                tile = {"type": "trafficLight", "id": f"light_{x}_{z}"} # define the tile as a traffic light with a unique id based on its position
            else:
                continue

            tile.update(x=x, z=z) # add the position of the tile to the dictionary
            cells.append(tile)

    return jsonify(
        mapName=model.map_name,
        width=model.width,
        height=model.height,
        cells=cells,
    ) # returned JSON witht the dictionary of the map

def city_state(model):
    cars = []
    for agent in model.agents:
        if isinstance(agent, Car) and agent.cell is not None:
            x, z = agent.cell.coordinate # fit the coordinate system used in WebGL (x, z) instead of the classic x & y
            cars.append({"id": str(agent.unique_id), "x": x, "z": z}) # add the position of the car to the list of cars

    lights = []
    for light in model.traffic_lights:
        x, z = light.cell.coordinate
        lights.append({
            "id": f"light_{x}_{z}", # use the sam ids as in the map route to identify the traffic lights
            "state": "green" if light.state else "red",
        }) # add the position and state of the traffic light to the list of lights

    return {
        "mapName": model.map_name,
        "runId": model.run_id,
        "step": model.steps,
        "running": model.running,
        "cars": cars,
        "trafficLights": lights,
        "generatedCars": model.generated_cars,
        "activeCars": len(cars), # number of cars that are currently in the grid, which is the same as the length of the cars list
        "completedTrips": model.completed_trips,
        "arrivals": [
            {"id": str(car_id), "x": x, "z": z}
            for car_id, (x, z) in model.arrivals
        ]
    }

# now this route mainly works while considering if there's a lock on the model, 
# to avoid race conditions when updating the model while it's being accessed
@app.get("/api/state")
@cross_origin()
def get_city_state():
    with simulation_lock:
        model = cityModel
        if model is None:
            return jsonify({"error": "Initialize the simulation first."}), 409
        return jsonify(city_state(model))


# reset the simulation to its initial state, with a new run_id and no cars in the grid
@app.post("/api/reset")
@cross_origin()
def reset_city():
    global cityModel, currentStep

    # model = CityModel(1, map_name="2025_base.txt")
    # start, goal = (0, 0), (32, 10) # define the start and goal positions for the demo route
    # route = model.find_route(start, goal)
    # if route is None:
    #     return jsonify({"error": "Demo route is unreachable."}), 500

    # Car(model, model.grid[start], route=route) # create a new car at the start position with the demo route


    # test with a shared route for multiple cars, to test the traffic light rules
    # model = CityModel(2, map_name="2026_base.txt", periodic_spawn = True)
    # merge_cell, goal = (1, 1), (32, 10)
    # shared_route = model.find_route(merge_cell, goal)
    # if shared_route is None:
    #     return jsonify({"error": "Demo route is unreachable."}), 500

    # for start in ((0, 1), (1, 2)):
    #     Car(model, model.grid[start], route=[start, *shared_route])
    
    model = CityModel(0, map_name="2026_base.txt", periodic_spawn=True) # CHANGE MAP NAME HERE TO TEST DIFFERENT MAPS
    model.entry_candidates.extend([(1, 1), (1, 35), (34, 1), (34, 35)])
    
    with simulation_lock:
        cityModel = model
        currentStep = 0
        return jsonify(city_state(model)) # return the state of the simulation after resetting it

# determine if the simulation is running, and if so, advance it by one step
@app.post("/api/step")
@cross_origin()
def advance_city():
    global currentStep

    data = request.get_json(silent=True) # "silent=True" means that if the request does not contain valid JSON, it will return None instead of raising an error
    if not isinstance(data, dict) or not isinstance(data.get("runId"), str):
        return jsonify({"error": "A runId is required to advance the simulation."}), 400

    with simulation_lock:
        model = cityModel
        if model is None:
            return jsonify({"error": "Initialize the simulation first."}), 409
        if data["runId"] != model.run_id:
            return jsonify({"error": "The simulation has been restarted."}), 409 # safe againts delayed requests from previous runs

        if model.running:
            model.step()
            currentStep = model.steps
            if not model.periodic_spawn and model.completed_trips >= model.num_agents:
                model.running = False # if all cars have completed their trips, stop the simulation

        return jsonify(city_state(model))

# This route will be used to get the positions of the agents
@app.route("/getAgents", methods=["GET"])
@cross_origin()
def getAgents():
    global cityModel

    if request.method == "GET":
        # Get the positions of the agents and return them to WebGL in JSON.json.t.
        # Note that the positions are sent as a list of dictionaries, where each dictionary has the id and position of an agent.
        # The y coordinate is set to 1, since the agents are in a 3D world. The z coordinate corresponds to the row (y coordinate) of the grid in mesa.
        try:
            agentCells = cityModel.grid.all_cells.select(
                lambda cell: any(isinstance(obj, Car) for obj in cell.agents)
            ).cells
            # print(f"CELLS: {agentCells}")

            agents = [
                (cell.coordinate, agent)
                for cell in agentCells
                for agent in cell.agents
                if isinstance(agent, Car)
            ]
            # print(f"AGENTS: {agents}")

            agentPositions = [
                {"id": str(a.unique_id), "x": coordinate[0], "y": 1, "z": coordinate[1]}
                for (coordinate, a) in agents
            ]
            # print(f"AGENT POSITIONS: {agentPositions}")

            return jsonify({"positions": agentPositions})
        except Exception as e:
            print(e)
            return jsonify({"message": "Error with the agent positions"}), 500


# This route will be used to get the positions of the obstacles
@app.route("/getObstacles", methods=["GET"])
@cross_origin()
def getObstacles():
    global cityModel

    if request.method == "GET":
        try:
            # Get the positions of the obstacles and return them to WebGL in JSON.json.t.
            # Same as before, the positions are sent as a list of dictionaries, where each dictionary has the id and position of an obstacle.

            obstacleCells = cityModel.grid.all_cells.select(
                lambda cell: any(isinstance(obj, Obstacle) for obj in cell.agents)
            )
            # print(f"CELLS: {agentCells}")

            agents = [
                (cell.coordinate, agent)
                for cell in obstacleCells
                for agent in cell.agents
                if isinstance(agent, Obstacle)
            ]
            # print(f"AGENTS: {agents}")

            obstaclePositions = [
                {"id": str(a.unique_id), "x": coordinate[0], "y": 1, "z": coordinate[1]}
                for (coordinate, a) in agents
            ]
            # print(f"OBSTACLE POSITIONS: {obstaclePositions}")

            return jsonify({"positions": obstaclePositions})
        except Exception as e:
            print(e)
            return jsonify({"message": "Error with obstacle positions"}), 500


# This route will be used to update the model
@app.route("/update", methods=["GET"])
@cross_origin()
def updateModel():
    global currentStep, cityModel
    if request.method == "GET":
        try:
            # Update the model and return a message to WebGL saying that the model was updated successfully
            with simulation_lock: #again, if the lock is already acquired by another thread, this blocks the current thread until it's released
                cityModel.step()
                currentStep += 1

            return jsonify(
                {
                    "message": f"Model updated to step {currentStep}.",
                    "currentStep": currentStep,
                }
            )
        except Exception as e:
            print(e)
            return jsonify({"message": "Error during step."}), 500


if __name__ == "__main__":
    # Run the flask server in port 8585
    host = os.environ.get("FLASK_HOST", "localhost")
    port = int(os.environ.get("FLASK_PORT", "8585"))
    debug = os.environ.get("FLASK_DEBUG", "true").lower() in ("1", "true", "yes")
    app.run(host=host, port=port, debug=debug)
