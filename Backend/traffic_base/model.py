from mesa import Model
from mesa.discrete_space import OrthogonalMooreGrid
from .agent import *
import json
from pathlib import Path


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

    def __init__(self, N, seed=42, *, map_name="2025_base.txt"):

        super().__init__(seed=seed)

        # Load the map dictionary. The dictionary maps the characters in the map file to the corresponding agent.
        # dataDictionary = json.load(open("city_files/mapDictionary.json"))
        city_files = Path(__file__).resolve().parents[1] / "city_files"
        with (city_files / "mapDictionary.json").open(encoding="utf-8") as dictionary_file:
            dataDictionary = json.load(dictionary_file) # load the map dictionary directly from the city_files directory

        self.num_agents = N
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

    def forward_position(self, position):
        x, y = position
        if not (0 <= x < self.width and 0 <= y < self.height): # check if the position is within the grid boundaries
            return None

        # check if there is a Road agent in the current position and get its direction to calculate the next position
        for agent in self.grid[position].agents:
            if isinstance(agent, Road):
                dx, dy = self.DIRECTION_OFFSETS[agent.direction]
                next_x, next_y = x + dx, y + dy
                if 0 <= next_x < self.width and 0 <= next_y < self.height: # only return the next position if it is within the grid boundaries
                    return (next_x, next_y)

        return None # out of bounds or no Road agent found

    def forward_connection(self, position):
        target = self.forward_position(position) # get the next position in the direction of the Road agent at the current position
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

    def step(self):
        """Advance the model by one step."""
        self.agents.shuffle_do("step")
