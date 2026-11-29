"""
I used ChatGPT-6.2 Sol for assistance and guidance in writing this code. Mainly for ideas and suggestions 
on how to implement certain features, as well as explanations of certain concepts I didn't fully 
understand. None of the code here was directly copied from ChatGPT-6.2 Sol nor was it directly generated 
and inserted by the AI; I reviewed and validated whatever it gave me, prior to adding it myself.
"""

from mesa.discrete_space import CellAgent, FixedAgent

class Car(CellAgent):
    """
    Agent that moves randomly.
    """
    def __init__(self, model, cell):
        """
        Creates a new random agent.
        Args:
            model: Model reference for the agent
            cell: The initial position of the agent
        """
        super().__init__(model)
        self.cell = cell

    def step(self):
        """ 
        Determines the new direction it will take, and then moves
        """
        pass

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
        self.route = path
        self.route_index = 0

    def step(self): # take the next step in the route if there is oneinsside of the route list
        if self.route_index + 1 < len(self.route):
            next_position = self.route[self.route_index + 1]
            self.cell = self.model.grid[next_position]
            self.route_index += 1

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
