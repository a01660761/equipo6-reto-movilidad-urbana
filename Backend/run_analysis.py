"""
I used ChatGPT-6.2 Sol for assistance and guidance in writing this code. Mainly for ideas and suggestions 
on how to implement certain features, as well as explanations of certain concepts I didn't fully 
understand. None of the code here was directly copied from ChatGPT-6.2 Sol nor was it directly generated 
and inserted by the AI; I reviewed and validated whatever it gave me, prior to adding it myself.

This one was mostly based on the activities from Professor Roberto's class.
"""

# functionality imports
import argparse
import csv
from collections import Counter, deque
from datetime import date, datetime, timezone
from pathlib import Path

# project imports
from city_server import city_state
from traffic_base.agent import Destination, Road, Traffic_Light
from traffic_base.model import CityModel


def build_adjacency(city):
    pending = deque((entry, None) for entry in city.entry_candidates)
    visited = set(pending) # set of (origin, previous) pairs to avoid revisiting the same connection
    adjacency = {}

    while pending: # while there are still nodes to explore
        origin, previous = pending.popleft()
        targets = city.turn_connections(origin)
        targets.extend(city.destination_connections(origin))
        forward = city.forward_connection(origin, previous)
        if forward is not None:
            targets.append(forward)

        for target in targets: # for each target node, mark the connection in the adjacency matrix
            adjacency[origin, target] = 1
            next_state = (target, origin)
            if next_state not in visited:
                visited.add(next_state)
                pending.append(next_state)

    return adjacency


def write_matrix(path, nodes, values):
    labels = [f"({x},{z})" for x, z in nodes]

    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(["origen/destino", *labels])
        for origin, label in zip(nodes, labels):
            row = [values.get((origin, target), 0) for target in nodes]
            writer.writerow([label, *row])


def save_matrices(folder, city, transitions):
    cells = {
        agent.cell.coordinate
        for kind in (Road, Traffic_Light, Destination)
        for agent in city.agents_by_type.get(kind, ())
    } # get all the coordinates of the cells that contain roads, traffic lights, or destinations

    nodes = sorted(cells, key=lambda position: (position[1], position[0]))

    adjacency = build_adjacency(city)
    unexpected = transitions.keys() - adjacency.keys()
    if unexpected:
        raise ValueError(f"Transición observada fuera de la adyacencia: {next(iter(unexpected))}")

    departures = Counter()
    for (origin, _), count in transitions.items():
        departures[origin] += count

    probabilities = {
        (origin, target): count / departures[origin]
        for (origin, target), count in transitions.items()
    }

    write_matrix(folder / "transitions.csv", nodes, transitions)
    write_matrix(folder / "adjacency.csv", nodes, adjacency)
    write_matrix(folder / "probabilities.csv", nodes, probabilities)

def save_statistics(path, state):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(
        f"Autos generados: {state['generatedCars']}\n"
        f"Autos que llegaron: {state['completedTrips']}\n"
        f"Autos circulando: {state['activeCars']}\n",
        encoding="utf-8",
    )

    temporary.replace(path)

def plot_matrices(folder, map_name, steps):
    import numpy as np
    from matplotlib import pyplot as plt

    specs = [
        ("adjacency", "adyacencia", "Matriz de adyacencia", "Blues", "Conexión permitida"),
        ("transitions", "transiciones", "Matriz de transiciones", "Oranges", "Movimientos observados"),
        ("probabilities", "probabilidad", "Matriz de probabilidad", "Purples", "Probabilidad observada"),
    ]

    for filename, output_name, title, cmap, unit in specs:
        with (folder / f"{filename}.csv").open(newline="", encoding="utf-8") as file:
            reader = csv.reader(file)
            labels = next(reader)[1:]
            matrix = np.array([row[1:] for row in reader], dtype=float)

        fig, ax = plt.subplots(figsize=(6, 5.5), layout="constrained")
        fig.suptitle(f"{title} · {Path(map_name).stem} · {steps} turnos", fontweight="bold")
        origins, destinations = np.nonzero(matrix)
        image = ax.scatter(
            destinations, origins,
            c=matrix[origins, destinations],
            cmap=cmap, vmin=0, vmax=max(1, matrix.max()),
            marker="s", s=4, edgecolors="none",
        )

        ax.set_xlim(-0.5, matrix.shape[1] - 0.5)
        ax.set_ylim(matrix.shape[0] - 0.5, -0.5)
        ax.set_aspect("equal")
        
        ax.set(title=f"Vista completa · {len(labels)} celdas",
               xlabel="Índice del destino", ylabel="Índice del origen")

        colorbar = fig.colorbar(image, ax=ax, shrink=0.82, label=unit)

        if filename == "adjacency":
            colorbar.set_ticks([0, 1])

        fig.savefig(folder / f"{output_name}-{steps}-turnos.png", dpi=300)
        plt.close(fig)

def heat_map(folder, city, occupancy):
    import numpy as np
    from matplotlib import pyplot as plt
    from matplotlib.patches import Patch
    from matplotlib.ticker import MaxNLocator
    from matplotlib.colors import LinearSegmentedColormap, PowerNorm

    grid = np.ma.masked_all((city.height, city.width), dtype=int)
    for kind in (Road, Traffic_Light, Destination):
        for agent in city.agents_by_type.get(kind, ()):
            x, z = agent.cell.coordinate
            grid[z, x] = occupancy[x, z]

    outside = "#cbd5e1"
    cmap = LinearSegmentedColormap.from_list(
        "ocupacion_vial",
        [
            (0.00, "#f8fafc"),
            (0.18, "#f8bd45"),
            (0.50, "#f07820"),
            (0.78, "#c72f25"),
            (1.00, "#78132d"),
        ],
    ).with_extremes(bad=outside)

    norm = PowerNorm(gamma=0.55, vmin=0, vmax=max(1, max(occupancy.values(), default=0)))
    fig, ax = plt.subplots(figsize=(6.8, 6.1), layout="constrained")
    fig.suptitle("Mapa de calor de ocupación vial", fontweight="bold")

    image = ax.imshow(
        grid, origin="lower", interpolation="nearest", cmap=cmap,
        norm=norm,
    )
    
    ax.set(title=f"{Path(city.map_name).stem} · {city.steps} turnos",
           xlabel="Coordenada x", ylabel="Coordenada z")
    ax.legend(
        handles=[Patch(facecolor=outside, label="Fuera de la red vial")],
        loc="upper center", bbox_to_anchor=(0.5, -0.15), frameon=False,
    )
    colorbar = fig.colorbar(
        image, ax=ax, shrink=0.82, label="Ocupación acumulada (auto-turnos)",
    )
    colorbar.locator = MaxNLocator(integer=True)
    colorbar.update_ticks()

    fig.savefig(folder / f"ocupacion-{city.steps}-turnos.png", dpi=300)
    plt.close(fig)

def run_analysis(city, steps, folder):
    transitions = Counter()
    occupancy = Counter()
    previous = {}
    stats_path = folder / "statistics.txt"

    save_statistics(stats_path, city_state(city))

    while city.running and city.steps < steps:
        city.step()
        state = city_state(city)
        active = {car["id"]: (car["x"], car["z"]) for car in state["cars"]}
        occupancy.update(active.values())
        arrivals = {car["id"]: (car["x"], car["z"]) for car in state["arrivals"]}

        for car_id, target in (active | arrivals).items():
            origin = previous.get(car_id)
            if origin is not None and origin != target:
                transitions[origin, target] += 1

        previous = active
        save_statistics(stats_path, state)

    save_matrices(folder, city, transitions) # save the adjacency, transition, and probability matrices to CSV files in the specified folder
    plot_matrices(folder, city.map_name, city.steps)
    heat_map(folder, city, occupancy)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Analiza una run de la simulación.")
    parser.add_argument("--map", default="2026_base.txt")
    parser.add_argument("--steps", type=int, default=100)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--spawn-interval", type=int, default=10)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parent / "run_statistic_results")
    args = parser.parse_args()

    if args.steps < 1:
        parser.error("--steps debe ser mayor que cero.")

    city = CityModel(
        0, seed=args.seed, map_name=args.map,
        periodic_spawn=True, spawn_interval=args.spawn_interval,
    )

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%SZ") # get the current UTC timestamp in the format YYYYMMDD-HHMMSSZ
    scenario = f"s{args.seed}-i{args.spawn_interval}-t{args.steps}"
    folder = args.output / f"{stamp}-{Path(args.map).stem}-{scenario}-{city.run_id[:8]}"
    folder.mkdir(parents=True, exist_ok=False)
    run_analysis(city, args.steps, folder)