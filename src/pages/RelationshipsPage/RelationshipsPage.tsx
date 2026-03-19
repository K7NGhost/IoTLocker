import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import { useNavigate } from "react-router-dom";

import {
  isNativeHostAvailable,
  sendBridgeCommand,
  subscribeNativeEvent,
} from "../../utils/nativeBridge";
import { useAppSelector } from "../../state/hooks";
import { devicesSelectors } from "../../state/devicesSlice";
import { getIconKeyFromTags } from "../../utils/deviceIcon";

type RelatedDevicePayload = {
  id?: string;
  Id?: string;
  parentDeviceId?: string;
  ParentDeviceId?: string;
  relatedDeviceId?: string;
  RelatedDeviceId?: string;
  relationship?: string;
  Relationship?: string;
  relatedDeviceName?: string;
  RelatedDeviceName?: string;
};

type DeviceDetailsPayload = {
  id?: string;
  Id?: string;
  name?: string;
  Name?: string;
  relatedDevices?: RelatedDevicePayload[];
  RelatedDevices?: RelatedDevicePayload[];
};

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function pickId(payload: any): string {
  return asString(payload?.id) || asString(payload?.Id);
}

type GraphNode = {
  id: string;
  label: string;
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
};

type GraphLink = {
  id: string;
  source: string | GraphNode;
  target: string | GraphNode;
  label: string;
};

const RelationshipsPage = () => {
  const navigate = useNavigate();
  const devices = useAppSelector(devicesSelectors.selectAll);
  const deviceIds = useMemo(
    () => devices.map((d) => d.id).filter(Boolean),
    [devices],
  );

  // Track which device ids we've already requested details for.
  const requestedIdsRef = useRef<Set<string>>(new Set());

  const [relationshipsByParent, setRelationshipsByParent] = useState<
    Record<string, RelatedDevicePayload[]>
  >({});

  const svgRef = useRef<SVGSVGElement | null>(null);
  const simulationRef = useRef<d3.Simulation<GraphNode, undefined> | null>(
    null,
  );

  useEffect(() => {
    if (!isNativeHostAvailable()) return;
    // Ask once for the current device list; avoid looping on devices_update.
    void sendBridgeCommand("request_devices");
  }, []);

  useEffect(() => {
    if (!isNativeHostAvailable()) return;

    const handler = (payload: DeviceDetailsPayload) => {
      const parentId = pickId(payload);
      if (!parentId) return;

      const rels = (payload?.relatedDevices ??
        payload?.RelatedDevices ??
        []) as RelatedDevicePayload[] | undefined;

      setRelationshipsByParent((prev) => ({
        ...prev,
        [parentId]: Array.isArray(rels) ? rels : [],
      }));
    };

    return subscribeNativeEvent("device_details", handler);
  }, []);

  useEffect(() => {
    if (!isNativeHostAvailable()) return;

    const toRequest = deviceIds.filter(
      (id) => !requestedIdsRef.current.has(id),
    );
    if (toRequest.length === 0) return;

    // Chunk requests to avoid freezing the host with a burst.
    const CHUNK_SIZE = 10;
    let cancelled = false;

    const sendChunk = (start: number) => {
      if (cancelled) return;
      const chunk = toRequest.slice(start, start + CHUNK_SIZE);
      for (const id of chunk) {
        requestedIdsRef.current.add(id);
        void sendBridgeCommand("request_device", { id });
      }
      if (start + CHUNK_SIZE < toRequest.length) {
        window.setTimeout(() => sendChunk(start + CHUNK_SIZE), 50);
      }
    };

    sendChunk(0);

    return () => {
      cancelled = true;
    };
  }, [deviceIds]);

  const graph = useMemo(() => {
    const nodeMap = new Map<string, GraphNode>();

    devices.forEach((d, index) => {
      nodeMap.set(d.id, {
        id: d.id,
        label: d.name,
        // Initial grid hint; D3 will settle positions.
        x: (index % 5) * 220,
        y: Math.floor(index / 5) * 120,
      });
    });

    const links: GraphLink[] = [];
    for (const [parentId, rels] of Object.entries(relationshipsByParent)) {
      for (const rel of rels) {
        const toId =
          asString(rel?.relatedDeviceId) || asString(rel?.RelatedDeviceId);
        if (!toId) continue;

        const label = (
          asString(rel?.relationship) ||
          asString(rel?.Relationship) ||
          "Related Device"
        ).trim();

        if (!nodeMap.has(toId)) {
          const name = (
            asString(rel?.relatedDeviceName) ||
            asString(rel?.RelatedDeviceName) ||
            toId
          ).trim();
          nodeMap.set(toId, { id: toId, label: name });
        }

        links.push({
          id: `${parentId}->${toId}`,
          source: parentId,
          target: toId,
          label,
        });
      }
    }

    return {
      nodes: Array.from(nodeMap.values()),
      links,
    };
  }, [devices, relationshipsByParent]);

  const devicesById = useMemo(() => {
    const map = new Map<string, (typeof devices)[number]>();
    for (const d of devices) {
      const id = (d.id ?? "").trim();
      if (id) map.set(id, d);
    }
    return map;
  }, [devices]);

  const nodeColorByKey = useMemo(() => {
    const fnv1a = (input: string) => {
      // 32-bit FNV-1a
      let hash = 0x811c9dc5;
      for (let i = 0; i < input.length; i++) {
        hash ^= input.charCodeAt(i);
        hash = (hash * 0x01000193) >>> 0;
      }
      return hash >>> 0;
    };

    const colorFor = (key: string) => {
      const h = fnv1a(key);
      const hue = h % 360;
      // Slightly different palettes for light/dark backgrounds are handled by opacity.
      return `hsl(${hue} 75% 55%)`;
    };

    return colorFor;
  }, []);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    // Relationship graph tuning knobs
    // - Increase LINK_DISTANCE to make lines longer (nodes further apart).
    // - NODE_RADIUS must match the circle radius below.
    // - ARROW_REF_X / TARGET_TRIM control how close the arrow lands to the node.
    const NODE_RADIUS = 25;
    const LINK_DISTANCE = 220;
    const CHARGE_STRENGTH = -450;
    const COLLIDE_RADIUS = NODE_RADIUS * 2;
    const SOURCE_TRIM = NODE_RADIUS + 2;
    const TARGET_TRIM = NODE_RADIUS + 6;
    const ARROW_REF_X = 4;

    // Clean up any prior render/simulation.
    simulationRef.current?.stop();

    const svg = d3.select(svgEl);
    svg.selectAll("*").remove();

    const { width, height } = svgEl.getBoundingClientRect();
    const w = Math.max(600, Math.floor(width));
    const h = Math.max(400, Math.floor(height));

    svg.attr("viewBox", `0 0 ${w} ${h}`);

    const g = svg.append("g");

    // Zoom/pan.
    svg.call(
      d3
        .zoom<SVGSVGElement, unknown>()
        .scaleExtent([0.2, 4])
        .on("zoom", (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
          g.attr("transform", event.transform.toString());
        }),
    );

    // Arrowhead marker.
    const defs = svg.append("defs");
    defs
      .append("marker")
      .attr("id", "arrow")
      .attr("viewBox", "0 -5 10 10")
      .attr("refX", ARROW_REF_X)
      .attr("refY", 0)
      .attr("markerWidth", 6)
      .attr("markerHeight", 6)
      .attr("orient", "auto")
      .append("path")
      .attr("d", "M0,-5L10,0L0,5")
      .attr("fill", "currentColor");

    // Copy nodes/links so D3 can mutate positions.
    const nodes: GraphNode[] = graph.nodes.map((n) => ({ ...n }));
    const links: GraphLink[] = graph.links.map((l) => ({ ...l }));

    const fillForNode = (n: GraphNode) => {
      const device = devicesById.get(n.id);
      const iconKey = (getIconKeyFromTags((device as any)?.tags) ?? "").trim();
      return nodeColorByKey(iconKey || n.id);
    };

    const strokeForNode = (n: GraphNode) => {
      const c = d3.color(fillForNode(n));
      return (c ? c.darker(0.9) : d3.color("#64748b")!).formatHex().toString();
    };

    const linkForce = d3
      .forceLink<GraphNode, GraphLink>(links)
      .id((d: GraphNode) => d.id)
      .distance(LINK_DISTANCE)
      .strength(0.8);

    const simulation = d3
      .forceSimulation<GraphNode>(nodes)
      .force("link", linkForce)
      .force("charge", d3.forceManyBody().strength(CHARGE_STRENGTH))
      .force("center", d3.forceCenter(w / 2, h / 2))
      .force("collide", d3.forceCollide(COLLIDE_RADIUS));

    simulationRef.current = simulation;

    // Links
    const link = g
      .append("g")
      .attr("stroke", "currentColor")
      .attr("stroke-opacity", 0.35)
      .selectAll<SVGLineElement, GraphLink>("line")
      .data(links, (d: GraphLink) => d.id)
      .join("line")
      .attr("stroke-width", 2)
      .attr("marker-end", "url(#arrow)");

    // Nodes
    const node = g
      .append("g")
      .selectAll<SVGGElement, GraphNode>("g")
      .data(nodes, (d: GraphNode) => d.id)
      .join("g")
      .attr("role", "link")
      .attr("tabindex", 0)
      .style("cursor", "pointer")
      .on("click", (event: MouseEvent, d: GraphNode) => {
        // Prevent click navigation after dragging.
        if ((event as any).defaultPrevented) return;

        const device = devicesById.get(d.id);
        navigate(
          `/devicedetails/${encodeURIComponent(d.id)}`,
          device
            ? {
                state: {
                  device,
                  isFavorite: Boolean((device as any)?.isFavorite),
                },
              }
            : undefined,
        );
      })
      .on("keydown", (event: KeyboardEvent, d: GraphNode) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        const device = devicesById.get(d.id);
        navigate(
          `/devicedetails/${encodeURIComponent(d.id)}`,
          device
            ? {
                state: {
                  device,
                  isFavorite: Boolean((device as any)?.isFavorite),
                },
              }
            : undefined,
        );
      })
      .call(
        d3
          .drag<SVGGElement, GraphNode>()
          .on(
            "start",
            (
              event: d3.D3DragEvent<SVGGElement, GraphNode, unknown>,
              d: GraphNode,
            ) => {
              if (!event.active) simulation.alphaTarget(0.3).restart();
              d.fx = d.x;
              d.fy = d.y;
            },
          )
          .on(
            "drag",
            (
              event: d3.D3DragEvent<SVGGElement, GraphNode, unknown>,
              d: GraphNode,
            ) => {
              d.fx = event.x;
              d.fy = event.y;
            },
          )
          .on(
            "end",
            (
              event: d3.D3DragEvent<SVGGElement, GraphNode, unknown>,
              d: GraphNode,
            ) => {
              if (!event.active) simulation.alphaTarget(0);
              // Keep fixed position so the user's layout persists while the page is open.
              d.fx = d.x;
              d.fy = d.y;
            },
          ),
      );

    node
      .append("circle")
      .attr("r", NODE_RADIUS)
      .attr("fill", (d: GraphNode) => fillForNode(d))
      .attr("opacity", 0.22)
      .attr("stroke", (d: GraphNode) => strokeForNode(d))
      .attr("stroke-width", 2)
      .attr("stroke-opacity", 0.85);

    node
      .append("text")
      .attr("x", NODE_RADIUS + 5)
      .attr("y", 0)
      .attr("dominant-baseline", "middle")
      .attr("font-size", 13)
      .attr(
        "font-family",
        'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji"',
      )
      .attr("font-weight", 600)
      .attr("letter-spacing", "0.2px")
      .attr("fill", "currentColor")
      .attr("pointer-events", "none")
      .text((d: GraphNode) => d.label);

    // Hover affordance
    node
      .on("mouseenter", function (this: SVGGElement) {
        d3.select(this)
          .select("circle")
          .attr("opacity", 0.35)
          .attr("stroke-width", 3);
      })
      .on("mouseleave", function (this: SVGGElement) {
        d3.select(this)
          .select("circle")
          .attr("opacity", 0.22)
          .attr("stroke-width", 2);
      });

    simulation.on("tick", () => {
      const resolvePoint = (endpoint: string | GraphNode) => {
        if (endpoint && typeof endpoint === "object") {
          return {
            x: endpoint.x ?? 0,
            y: endpoint.y ?? 0,
          };
        }
        return { x: 0, y: 0 };
      };

      const computeTrimmed = (d: GraphLink) => {
        const { x: sx, y: sy } = resolvePoint(d.source);
        const { x: tx, y: ty } = resolvePoint(d.target);

        const dx = tx - sx;
        const dy = ty - sy;
        const dist = Math.hypot(dx, dy) || 1;

        const ux = dx / dist;
        const uy = dy / dist;

        // Prevent inverted segments if nodes overlap.
        const available = Math.max(1, dist - 1);
        const sourceTrim = Math.min(SOURCE_TRIM, available / 2);
        const targetTrim = Math.min(TARGET_TRIM, available / 2);

        const x1 = sx + ux * sourceTrim;
        const y1 = sy + uy * sourceTrim;
        const x2 = tx - ux * targetTrim;
        const y2 = ty - uy * targetTrim;

        return { x1, y1, x2, y2, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
      };

      link.each(function (this: SVGLineElement, d: GraphLink) {
        const p = computeTrimmed(d);
        d3.select(this)
          .attr("x1", p.x1)
          .attr("y1", p.y1)
          .attr("x2", p.x2)
          .attr("y2", p.y2);
      });

      node.attr("transform", (d: GraphNode) => `translate(${d.x},${d.y})`);
    });

    return () => {
      simulation.stop();
    };
  }, [graph, devicesById, navigate, nodeColorByKey]);

  return (
    <div className="flex flex-col gap-4 pb-8">
      <div className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 p-4">
        <h1 className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">
          Relationships
        </h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1">
          One-way device relationship graph
        </p>
      </div>

      <div
        className="rounded-2xl border bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 shadow-md shadow-black/5 overflow-hidden"
        style={{ height: "70vh" }}
      >
        <svg
          ref={svgRef}
          className="w-full h-full text-neutral-700 dark:text-neutral-200"
        />
      </div>
    </div>
  );
};

export default RelationshipsPage;
