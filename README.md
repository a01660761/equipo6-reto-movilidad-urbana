# Reto: Movilidad Urbana — Equipo 6:

## Descripción del proyecto

Proyecto académico de la unidad de formación TC2008B, Sistemas
Multiagentes y Gráficas Computacionales, del Tecnológico de Monterrey.

Como objetivo se nos asignó desarrollar una simulación multiagente
de tráfico vehicular, utilizando 'Mesa' en Python y una visualización 3D
en WebGL. Considerando que se nos proporcionarán diferentes mapas o ambientes de prueba, los vehículos deberán desplazarse
hacia sus destinos, respetando el sentido de las calles y los semáforos,
evitando colisionar con los edificios u otros vehículos.

Finalmente, se cuenta con un servidor conectará el modelo de Mesa con su representación gráfica en WebGL.

## Integrantes del equipo

- Manuel Montero Martínez (A01660761)
- Ariel Pulver (A01786822)

## Instalación y ejecución

La forma más rápida y efectiva de ejecutar el proyecto es mediante el uso de la herramienta Docker y Docker Compose. La visualización requiere de un navegador con WebGL 2 (teóricamente la grán mayoría ya cuenta con ello).

```bash
git clone https://github.com/a01660761/equipo6-reto-movilidad-urbana.git
cd equipo6-reto-movilidad-urbana
docker compose up --build -d
```

Primeramente hay que abrir [localhost:5173](http://localhost:5173/) en el navegador para poder ver la simulación. El backend escucha en el puerto `8585` y la vista inicia la simulación una vez que la cargue.

Usando otra terminal, en la raíz del repositorio, se puede consultar su estado después de abrir la vista.

```bash
curl -fsS http://localhost:8585/api/state
```

La respuesta incluye el mapa, el turno actual, los vehículos activos y el estado de los semáforos. Para detener ambos servicios en simultaneo, ejecute `docker compose down`.

<details>
<summary>Ejecución local sin Docker (alternativa)</summary>

Se utilizó Python 3.12, Node.js 25.1 y pnpm 10.33.4 (node técnicamente también es válido) para igualar las versiones de los contenedores.

**Terminal 1**, desde la raíz del repositorio:

```bash
python3.12 -m venv "$HOME/.venvs/equipo6-movilidad"
source "$HOME/.venvs/equipo6-movilidad/bin/activate"
python -m pip install -r Backend/requirements.txt
FLASK_DEBUG=false python Backend/city_server.py
```

**Terminal 2**, desde la raíz del repositorio:

```bash
cd Frontend
pnpm install --frozen-lockfile
pnpm run dev --host 127.0.0.1
```

Y finalmente, abra [localhost:5173](http://localhost:5173/).

</details>

## Organización del repositorio

- `Backend/` <--- simulación y la API
  - `city_server.py` <--- inicia Flask y envía el mapa y el estado de la simulación al Front
  - `traffic_base/` <--- define el modelo de Mesa y el comportamiento de los vehículos y semáforos
  - `city_files/` <--- contiene los mapas y el `mapDictionary.json`, que define el significado de los símbolos en estos
- `Frontend/` <--- contiene la visualización con WebGL
  - `src/city.ts` <--- conecta la escena con la API y actualiza la representación de la ciudad
  - `libs/` <--- contiene utilidades de renderizado y carga de modelos
  - `assets/shaders/` <--- contiene los shaders, mientras que `public/models/` contiene los modelos que va a cargar la escena
- `compose.yaml` <--- arranca los dos servicios desde la raíz del repositorio

## Dependencias

- **Backend** · Python, Mesa, Flask y Flask-CORS. `Backend/requirements.txt` también incluye NetworkX y Requests.
- **Frontend** · TypeScript, Vite, TWGL y lil-gui. Las versiones se registran en `Frontend/pnpm-lock.yaml`.

## Uso de asistencia de IA

Utilizamos ChatGPT-6.2 Sol como apoyo para discutir decisiones y entender distintas partes de la implementación y Claude Sonnet (Anthropic) para explorar ideas y preparar varios borradores de código. No obstante, se revisó y probó cada propuesta o sugerencia obtenida, antes de ser implementada manualmente.
