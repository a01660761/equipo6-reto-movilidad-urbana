#include <iostream>
#include <vector>
#include <algorithm>
#include <climits>

using namespace std;

void aStar(const vector<vector<int>>& graph, const vector<int>& h, int start, int ziel) {
    int n = graph.size();
    vector<int> g(n, INT_MAX); // INT_MAX directly comes from climits
    vector<int> parent(n, -1);
    vector<bool> visited(n, false);
    g[start] = 0; // cost from start to start is 0 initially

    for (int step = 0; step < n; step++) {
        int current = -1; // no node selected yet

        for (int i = 0; i < n; i++) {
            if (!visited[i] && g[i] != INT_MAX) {
                if (current == -1 || g[i] + h[i] < g[current] + h[current]) {
                    current = i;
                } // select the node with the lowest f(n) = g(n) + h(n)
            }
        }

        if (current == -1) {
            break;
        } // no more reachable nodes

        if (current == ziel) {
            vector<int> path;
            for (int node = ziel; node != -1; node = parent[node]) {
                path.push_back(node);
            } // reconstruct the path from the goal to the to start

            reverse(path.begin(), path.end());
            cout << "Total of the shortest cost: " << g[ziel] << endl;
            cout << "Path: ";

            for (size_t n = 0; n < path.size(); n++) {
                cout << path[n] << " ";
            }

            cout << endl;
            return;
        }

        visited[current] = true;
        for (int next = 0; next < n; next++) {
            if (graph[current][next] > 0 && !visited[next]) {
                int ng = g[current] + graph[current][next];

                if (ng < g[next]) {
                    g[next] = ng;
                    parent[next] = current;
                } // update the cost and parent if a better path is found
            }
        }
    }

    cout << "No path exists." << endl;
}

int main() {
    vector<vector<int>> graph = {
        {0, 2, 4, 0, 0},
        {2, 0, 1, 7, 0},
        {4, 1, 0, 2, 8},
        {0, 7, 2, 0, 3},
        {0, 0, 8, 3, 0}
    };

    vector <int> h = {6, 5, 4, 2, 0};
    aStar(graph, h, 0, 4);

    return 0;
}