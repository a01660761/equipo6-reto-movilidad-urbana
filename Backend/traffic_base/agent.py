"""
I used ChatGPT-6.2 Sol for assistance and guidance in writing this code. Mainly for ideas and suggestions 
on how to implement certain features, as well as explanations of certain concepts I didn't fully 
understand. None of the code here was directly copied from ChatGPT-6.2 Sol nor was it directly generated 
and inserted by the AI; I reviewed and validated whatever it gave me, prior to adding it myself.

Here in this file we define the agents that will be used in the city model. The agents are the cars, 
traffic lights, destinations, obstacles and roads. We do so, alongside their respective methods that 
allow them to interact with the city and the other agents.
"""

from mesa.discrete_space import CellAgent, FixedAgent

class Car(CellAgent):
    """
    A car that follows a route one cell at a time.
    """
    def __init__(self, model, cell, *, route=None):
        """
        Creates a new car agent.
        Args:
            model: Model reference for the agent
            cell: The initial position of the agent
            route: Differentlyy from the first implementation, this is a list of coordinates 
            representing the route the car will follow
        """
        path = (cell.coordinate,) if route is None else tuple(route)
        if not path or path[0] != cell.coordinate:
            raise ValueError("The route must start at the car's initial cell.")

        super().__init__(model)
        self.cell = cell
        self.route = path if route is not None else None # specify the route as a list of coordinates, if provided; otherwise, set it to None
        self.route_index = 0

    def step(self):
        if self.cell is None or self.route is None:
            return

        if self.route_index + 1 < len(self.route): # check if there is a next position in the route
            next_position = self.route[self.route_index + 1] # get the next position in the route
            next_cell = self.model.grid[next_position] # get the cell corresponding to the next position

            if any(
                isinstance(agent, Car) # check for car ahead in the next cell
                or (isinstance(agent, Traffic_Light) and not agent.state) #check for red traffic light in the next cell
                for agent in next_cell.agents
            ):
                return # if there is a traffic light in the next cell and it is red, the car won't move (MAIN TRAFFIC LIGHT RULE)

            self.cell = next_cell
            self.route_index += 1

        if self.route_index == len(self.route) - 1 and any(
            isinstance(agent, Destination) for agent in self.cell.agents
        ): # check if the car has reached its destination
            arrival = (self.unique_id, self.cell.coordinate) # store the arrival information as a tuple of the car's unique ID and its current coordinate
            self.remove()
            self.model.completed_trips += 1
            self.model.arrivals.append(arrival) # add the arrival information to the model's arrivals list, so that it can be used for animation purposes

class Traffic_Light(FixedAgent):
    """
    Traffic light. Where the traffic lights are in the grid.
    """
    def __init__(self, model, cell, state = False, timeToChange = 10):
        """
        Creates a new Traffic light.
        Args:
            model: Model reference for the agent
            cell: The initial position of the agent
            state: Whether the traffic light is green or red
            timeToChange: After how many step should the traffic light change color 
        """
        super().__init__(model)
        self.cell = cell
        self.state = state
        self.timeToChange = timeToChange

    def step(self):
        """ 
        To change the state (green or red) of the traffic light in case you consider the time to change of each traffic light.
        """
        if self.model.steps % self.timeToChange == 0:
            self.state = not self.state

class Destination(FixedAgent):
    """
    Destination agent. Where each car should go.
    """
    def __init__(self, model, cell):
        """
        Creates a new destination agent
        Args:
            model: Model reference for the agent
            cell: The initial position of the agent
        """
        super().__init__(model)
        self.cell = cell

class Obstacle(FixedAgent):
    """
    Obstacle agent. Just to add obstacles to the grid.
    """
    def __init__(self, model, cell):
        """
        Creates a new obstacle.
        
        Args:
            model: Model reference for the agent
            cell: The initial position of the agent
        """
        super().__init__(model)
        self.cell = cell

class Road(FixedAgent):
    """
    Road agent. Determines where the cars can move, and in which direction.
    """
    def __init__(self, model, cell, direction= "Left"):
        """
        Creates a new road.
        Args:
            model: Model reference for the agent
            cell: The initial position of the agent
        """
        super().__init__(model)
        self.cell = cell
        self.direction = direction
