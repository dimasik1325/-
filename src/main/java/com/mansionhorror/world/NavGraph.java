package com.mansionhorror.world;

import com.jme3.math.Vector3f;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Hand authored waypoint graph for the stalker.
 *
 * <p>The mansion is intentionally built from axis-aligned rooms, so a compact
 * waypoint graph produces believable navigation without the cost and complexity
 * of a runtime NavMesh bake. Edges are undirected; floor changes (the two
 * staircases) are modelled with intermediate nodes so the monster appears to
 * climb instead of floating.</p>
 */
public final class NavGraph {

    private static final class Edge {
        final int target;
        final float cost;

        Edge(int target, float cost) {
            this.target = target;
            this.cost = cost;
        }
    }

    private static final class Waypoint {
        final int id;
        final Vector3f position;
        final int floor;
        final List<Edge> edges = new ArrayList<>(4);

        Waypoint(int id, Vector3f position, int floor) {
            this.id = id;
            this.position = position;
            this.floor = floor;
        }
    }

    private final List<Waypoint> nodes = new ArrayList<>();

    /** @return the id of the new waypoint */
    public int add(Vector3f position, int floor) {
        int id = nodes.size();
        nodes.add(new Waypoint(id, position.clone(), floor));
        return id;
    }

    public int add(float x, float y, float z, int floor) {
        return add(new Vector3f(x, y, z), floor);
    }

    public void link(int a, int b) {
        if (a < 0 || b < 0 || a >= nodes.size() || b >= nodes.size() || a == b) {
            return;
        }
        Waypoint wa = nodes.get(a);
        Waypoint wb = nodes.get(b);
        float cost = wa.position.distance(wb.position);
        if (!hasEdge(wa, b)) {
            wa.edges.add(new Edge(b, cost));
        }
        if (!hasEdge(wb, a)) {
            wb.edges.add(new Edge(a, cost));
        }
    }

    public void linkChain(int... ids) {
        for (int i = 0; i + 1 < ids.length; i++) {
            link(ids[i], ids[i + 1]);
        }
    }

    private boolean hasEdge(Waypoint waypoint, int target) {
        for (Edge edge : waypoint.edges) {
            if (edge.target == target) {
                return true;
            }
        }
        return false;
    }

    public int size() {
        return nodes.size();
    }

    public Vector3f position(int id) {
        return nodes.get(id).position.clone();
    }

    public int floorOf(int id) {
        return nodes.get(id).floor;
    }

    /** Nearest waypoint to an arbitrary position (also used for spawn snapping). */
    public int nearest(Vector3f position) {
        int best = 0;
        float bestDistance = Float.MAX_VALUE;
        for (Waypoint node : nodes) {
            float distance = node.position.distanceSquared(position);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = node.id;
            }
        }
        return best;
    }

    /** Dijkstra between two waypoints; returns the full id list including both ends. */
    public List<Integer> findPath(int from, int to) {
        List<Integer> path = new ArrayList<>();
        if (nodes.isEmpty()) {
            return path;
        }
        int count = nodes.size();
        float[] distance = new float[count];
        int[] previous = new int[count];
        boolean[] visited = new boolean[count];
        Arrays.fill(distance, Float.MAX_VALUE);
        Arrays.fill(previous, -1);
        distance[from] = 0f;

        for (int iteration = 0; iteration < count; iteration++) {
            int current = -1;
            float best = Float.MAX_VALUE;
            for (int i = 0; i < count; i++) {
                if (!visited[i] && distance[i] < best) {
                    best = distance[i];
                    current = i;
                }
            }
            if (current == -1) {
                break;
            }
            if (current == to) {
                break;
            }
            visited[current] = true;
            for (Edge edge : nodes.get(current).edges) {
                float candidate = distance[current] + edge.cost;
                if (candidate < distance[edge.target]) {
                    distance[edge.target] = candidate;
                    previous[edge.target] = current;
                }
            }
        }

        if (previous[to] == -1 && from != to) {
            return path; // unreachable
        }
        int cursor = to;
        path.add(cursor);
        while (cursor != from) {
            cursor = previous[cursor];
            if (cursor < 0) {
                path.clear();
                return path;
            }
            path.add(0, cursor);
        }
        return path;
    }

    /** Convenience: full path between two world positions. */
    public List<Vector3f> findPath(Vector3f from, Vector3f to) {
        int start = nearest(from);
        int end = nearest(to);
        List<Integer> ids = findPath(start, end);
        List<Vector3f> result = new ArrayList<>(ids.size());
        for (int id : ids) {
            result.add(nodes.get(id).position.clone());
        }
        return result;
    }
}
