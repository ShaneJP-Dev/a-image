/* Prometheus metrics, scraped from GET /metrics and charted in Grafana. */
import client from "prom-client";

export function createMetrics() {
  const registry = new client.Registry();
  client.collectDefaultMetrics({ register: registry });

  return {
    registry,
    httpDuration: new client.Histogram({
      name: "http_request_duration_seconds",
      help: "HTTP request duration by route and status",
      labelNames: ["method", "route", "status"] as const,
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
      registers: [registry],
    }),
    generationRequests: new client.Counter({
      name: "aimage_generation_requests_total",
      help: "Image requests by plan and outcome (accepted, blocked, quota_exceeded, rejected)",
      labelNames: ["plan", "outcome"] as const,
      registers: [registry],
    }),
    reports: new client.Counter({
      name: "aimage_reports_total",
      help: "Image reports, and whether they hid the image",
      labelNames: ["hidden"] as const,
      registers: [registry],
    }),
    reviewDecisions: new client.Counter({
      name: "aimage_review_decisions_total",
      help: "Admin moderation decisions",
      labelNames: ["decision"] as const,
      registers: [registry],
    }),
  };
}

export type Metrics = ReturnType<typeof createMetrics>;
