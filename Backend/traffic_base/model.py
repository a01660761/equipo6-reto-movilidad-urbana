"""
I used ChatGPT-6.2 Sol for assistance and guidance in writing this code. Mainly for ideas and suggestions 
on how to implement certain features, as well as explanations of certain concepts I didn't fully 
understand. None of the code here was directly copied from ChatGPT-6.2 Sol nor was it directly generated 
and inserted by the AI; I reviewed and validated whatever it gave me, prior to adding it myself.

In this file we define the class that represents the city model, which is responsible for managing 
the agents and their interactions with the ambient; the city. Adding methods that allow the agents to 
move through the city, find routes, and interact with traffic lights and other agents.

AS a side note, our implementation of A* was merely inspired and motivated by one of our Advanced 
Algorithms professors (Lizbeth Peralta), who asked us to develop the code for the algorithm in c++ 
as part of our course. Obviously we couldn't use that code directly, but it helped us understand 
the fundamentals behind the algorithm.

Find it at: Docs/Resources/a-star.cpp (repository root)
"""

from mesa import Model
from mesa.discrete_space import OrthogonalMooreGrid
from .agent import *
import json
from pathlib import Path
# from collections import deque #BFS
from heapq import heappop, heappush # for A* search
from itertools import count # for generating unique identifiers for the A* search nodes
from uuid import uuid4 # generate unique identifiers for agents


class CityModel(Model):
    """
    Creates a model based on a city map.

    Args:
        N: Number of agents in the simulation
        seed: Random seed for the model
        map_name: Name of the map file to load
    """

    DIRECTION_OFFSETS = {
        "Right": (1, 0),
        "Left": (-1, 0),
        "Up": (0, 1),
        "Down": (0, -1),
    } # defines the offsets for each direction in the grid, used for moving agents in the simulation

    def __init__(self, N, seed=42, *, map_name="2026_base.txt", periodic_spawn = False, spawn_interval = 10): # SPAWN INTERVAL

        if not isinstance(spawn_interval, int) or spawn_interval < 1:
            raise ValueError("spawn_interval must be a positive integer.")
        
        super().__init__(seed=seed)

        # Load the map dictionary. The dictionary maps the characters in the map file to the corresponding agent.
        # dataDictionary = json.load(open("city_files/mapDictionary.json"))
        city_files = Path(__file__).resolve().parents[1] / "city_files"
        with (city_files / "mapDictionary.json").open(encoding="utf-8") as dictionary_file:
            dataDictionary = json.load(dictionary_file) # load the map dictionary directly from the city_files directory

        self.num_agents = N
        self.periodic_spawn = periodic_spawn
        self.spawn_interval = spawn_interval # interval at which new cars are spawned in the simulation, if periodic_spawn is set to True
        self.map_name = map_name
        # note: .hex is a Property not a Method
        self.run_id = uuid4().hex # when /init is called, a new run_id is generated to uniquely identify the simulation run
        self.generated_cars = 0
        self.completed_trips = 0
        self.arrivals: list[tuple[int, tuple[int, int]]] = [] # important for the animation of the final step of each agent's trip, to show them arriving at their destination
        self.traffic_lights = []

        # Load the map file. The map file is a text file where each character represents an agent.
        with (city_files / map_name).open(encoding="utf-8") as baseFile:
            lines = baseFile.readlines()
            self.width = len(lines[0].strip())
            self.height = len(lines)

            self.grid = OrthogonalMooreGrid(
                [self.width, self.height], capacity=100, torus=False
            )

            # Goes through each character in the map file and creates the corresponding agent.
            for r, row in enumerate(lines):
                for c, col in enumerate(row.strip()):

                    cell = self.grid[(c, self.height - r - 1)]

                    if col in ["v", "^", ">", "<"]:
                        agent = Road(self, cell, dataDictionary[col])

                    elif col in ["S", "s"]:
                        agent = Traffic_Light(
                            self,
                            cell,
                            False if col == "S" else True,
                            int(dataDictionary[col]),
                        )
                        self.traffic_lights.append(agent)

                    elif col == "#":
                        agent = Obstacle(self, cell)

                    elif col == "D":
                        agent = Destination(self, cell)

        corners = {
            (0, 0),
            (0, self.height - 1),
            (self.width - 1, 0),
            (self.width - 1, self.height - 1),
        } # select the corners of the grid as entry candidates for agents

        self.entry_candidates = [
            position
            for position in sorted(corners)
            if any(isinstance(agent, Road) for agent in self.grid[position].agents)
        ] # then filter the corners to only include those that have a Road agent (set them as valid entry points for agents)

        self.running = True

    def forward_position(self, position, previous_position=None):
        x, y = position
        if not (0 <= x < self.width and 0 <= y < self.height):
            return None

        # check if the agent at the current position is a Road or Traffic_Light agent, 
        # and get the direction of movement based on that agent
        for agent in self.grid[position].agents:
            if isinstance(agent, Road):
                dx, dy = self.DIRECTION_OFFSETS[agent.direction]
                break

            # conserve the previous direction of movement if the agent is a Traffic_Light 
            # and the previous position is provided
            if isinstance(agent, Traffic_Light) and previous_position is not None:
                previous_x, previous_y = previous_position
                if not (0 <= previous_x < self.width and 0 <= previous_y < self.height):
                    return None

                dx, dy = x - previous_x, y - previous_y
                if (dx, dy) not in self.DIRECTION_OFFSETS.values():
                    return None # invalid direction
                break
        else: # linked to the for loop, if no Road or Traffic_Light agent is found at the current position then return None
            return None
        
        next_x, next_y = x + dx, y + dy
        if 0 <= next_x < self.width and 0 <= next_y < self.height:
            return (next_x, next_y) # return the next position in the direction of the Road agent at the current position
        return None

    def forward_connection(self, position, previous_position=None):
        target = self.forward_position(position, previous_position) # get the next position in the direction of the Road agent at the current position
        if target is None:
            return None

        if any(isinstance(agent, (Road, Traffic_Light, Destination))
            for agent in self.grid[target].agents
        ):
            return target # check if there's an object/agent in the next position

        return None

    def destination_connections(self, position):
        x, y = position
        if not (0 <= x < self.width and 0 <= y < self.height):
            return []

        if not any(isinstance(agent, Road) for agent in self.grid[position].agents):
            return []

        destinations = []
        for dx, dy in self.DIRECTION_OFFSETS.values():
            next_x, next_y = x + dx, y + dy
            if 0 <= next_x < self.width and 0 <= next_y < self.height:
                neighbor = self.grid[(next_x, next_y)] # check if the neighboring cell contains a Destination agent
                if any(isinstance(agent, Destination) for agent in neighbor.agents):
                    destinations.append((next_x, next_y))

        return destinations

    def turn_connections(self, position):
        x, y = position
        if not (0 <= x < self.width and 0 <= y < self.height):
            return []

        road = next(
            (agent for agent in self.grid[position].agents if isinstance(agent, Road)),
            None,
        ) # check if there's a Road agent at the current position and get its direction

        if road is None:
            return []

        forward_dx, forward_dy = self.DIRECTION_OFFSETS[road.direction]
        turns = []
        for direction, (dx, dy) in self.DIRECTION_OFFSETS.items():
            if forward_dx * dx + forward_dy * dy != 0: # dot product to check if the direction is perpendicular to the current direction of the Road agent
                continue

            target_x, target_y = x + dx, y + dy
            if not (0 <= target_x < self.width and 0 <= target_y < self.height):
                continue

            target = (target_x, target_y)
            if any(
                isinstance(agent, Road) and agent.direction == direction
                for agent in self.grid[target].agents
            ): # check if the incoming Road agent's direction matches the direction of the Road agent at the target position
                turns.append(target)

        return turns

    def find_route(self, start, destination, *, previous_position=None, avoid_occupied_first_step=False): # the asterisk (*) indicates that the following parameters must be specified as keyword arguments
        goal_x, goal_y = destination
        if not (0 <= goal_x < self.width and 0 <= goal_y < self.height):
            return None
        if not any(isinstance(agent, Destination) for agent in self.grid[destination].agents):
            return None  # discard if the destination is not a valid Destination agent

        ## begginig of the A* search algorithm implementation
        def heuristic_function(position):
            x, y = position
            return abs(goal_x - x) + abs(goal_y - y) # Manhattan distance heuristic

        start_state = (start, previous_position) # tuple with the current position and the previous position
        tie_breaker = count()
        pending = [(heuristic_function(start), 0, next(tie_breaker), start_state)] # we define the pending list as a priority queue, where each element is a tuple
        costs = {start_state: 0}
        parents = {start_state: None}

        while pending: # while there are still states to explore in the pending list,
            _, distance, _, state = heappop(pending) # pop the state with the lowest priority (lowest estimated total cost) from the pending list
            if distance != costs[state]:
                continue

            position, previous_position = state
            if position == destination:
                route = [] # reconstruct the route by backtracking from the destination to the start using the parents dictionary
                while state is not None:
                    route.append(state[0]) # add the current position to the route
                    state = parents[state]
                return route[::-1] # return the route in the correct order (from start to destination)

            # find all possible next positions
            options = self.turn_connections(position)
            options.extend(self.destination_connections(position))
            forward = self.forward_connection(position, previous_position)
            if forward is not None:
                options.append(forward)

            for target in options:
                if state == start_state and avoid_occupied_first_step and any(
                    isinstance(agent, Car) for agent in self.grid[target].agents
                ): # skip if the next position is occupied by a Car agent and we are at the first step of the route
                    continue

                next_state = (target, position)
                next_distance = distance + 1
                if next_distance >= costs.get(next_state, float("inf")):
                    continue # if the next distance is greater than or equal to the cost of reaching the next state, skip it

                costs[next_state] = next_distance
                parents[next_state] = state
                priority = next_distance + heuristic_function(target) # calculate the priority of the next state as the sum of the cost to reach it and the heuristic estimate to the destination
                heappush(pending, (priority, next_distance, next(tie_breaker), next_state)) # send the next state to the pending list

        return None

    def spawn_car(self, entry=None):
        """Create one car at a free entry with a reachable destination."""
        if entry is not None and entry not in self.entry_candidates:
            return None

        candidates = self.entry_candidates if entry is None else (entry,) # if no specific entry is provided, use all entry candidates; otherwise use the specified entry
        entries = [
            position
            for position in candidates
            if not any(isinstance(agent, Car) for agent in self.grid[position].agents)
        ] # filter the entries to only include those that are not occupied by a Car agent

        destinations = [
            agent.cell.coordinate
            for agent in self.agents_by_type.get(Destination, ())
        ] # get the coordinates of all Destination agents in the model

        # set both lists to random order
        self.random.shuffle(entries)
        self.random.shuffle(destinations)

        for start in entries:
            for goal in destinations:
                route = self.find_route(start, goal) # find a route from the start position to the goal position using the A* search algorithm
                if route is not None:
                    return Car(self, self.grid[start], route=route) # if a valid route is found, create a new Car agent at the start position with that route

        return None

    def step(self):
        """Advance the model by one step."""
        self.arrivals.clear() # each turn now clears the arrivals list, so that it can be populated with the new arrivals for the current step

        for light in self.traffic_lights:
            light.step() # update the state of each traffic light

        cars = self.agents_by_type.get(Car)
        if cars is not None:
            cars.shuffle_do("step") # shuffle the order of the cars BEFORE calling their step method to bring randomness

        if self.periodic_spawn and self.steps % self.spawn_interval == 0: # if periodic spawning is enabled and the current step is a multiple of the spawn interval
            spawned = 0
            for entry in self.entry_candidates:
                if self.spawn_car(entry) is not None:
                    spawned += 1

            if spawned == 0:
                self.running = False # if no cars were spawned, stop the simulation

        # import requests
        # import json

        # url = "http://10.49.12.56:5000/api/"
        # endpoint = "attempt"

        # data = {
        #     "year" : 2026,
        #     "classroom" : 322,
        #     "name" : "Equipo 6",
        #     "current_cars": sum(car.cell is not None for car in self.agents_by_type.get(Car, ())),
        #     "total_arrived": self.completed_trips,
        #     "total_spawned": self.generated_cars,
        # }

        # headers = {
        #     "Content-Type": "application/json"
        # }

        # response = requests.post(url+endpoint, data=json.dumps(data), headers=headers)

        # print("Request " + "successful" if response.status_code == 200 else "failed", "Status code:", response.status_code)
        # print("Response:", response.json())