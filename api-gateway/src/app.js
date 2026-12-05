import cors from "cors";
import express from "express";

function validateRunPayload(body) {
  const goal = typeof body?.goal === "string" ? body.goal.trim() : "";
  if (goal.length < 3) {
    const err = new Error("Goal must be at least 3 characters long.");
    err.statusCode = 400;
    throw err;
  }

  const mode = ["auto", "local", "llm"].includes(body?.mode) ? body.mode : "auto";
  const context_notes =
    typeof body?.context_notes === "string" ? body.context_notes : "";
  const rawMax = Number(body?.max_tasks);
  const max_tasks =
    Number.isInteger(rawMax) && rawMax >= 1 && rawMax <= 12 ? rawMax : 6;

  return { goal, mode, context_notes, max_tasks };
}

export function createGatewayApp({ store, agentClient }) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", async (_req, res) => {
    const runs = await store.listRuns();
    try {
      const upstream = await agentClient.getHealth();
      res.json({
        status: "ok",
        gateway: "node-express",
        stored_runs: runs.length,
        agent_service: upstream,
      });
    } catch (err) {
      res.status(200).json({
        status: "degraded",
        gateway: "node-express",
        stored_runs: runs.length,
        agent_service: {
          status: "unreachable",
          error: err.message,
        },
      });
    }
  });

  app.get("/api/runs", async (_req, res, next) => {
    try {
      const runs = await store.listRuns();
      res.json({ runs });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/runs/:runId", async (req, res, next) => {
    try {
      const run = await store.getRun(req.params.runId);
      if (!run) {
        return res.status(404).json({ error: "Run not found." });
      }
      res.json(run);
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/runs/:runId", async (req, res, next) => {
    try {
      const deleted = await store.deleteRun(req.params.runId);
      if (!deleted) {
        return res.status(404).json({ error: "Run not found." });
      }
      res.json({ deleted: req.params.runId });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/runs", async (req, res, next) => {
    try {
      const payload = validateRunPayload(req.body);
      const agentResult = await agentClient.runAgents(payload);
      const saved = await store.saveRun(agentResult);
      res.status(201).json(saved);
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/runs/stream", async (req, res) => {
    let payload;
    try {
      payload = validateRunPayload(req.body);
    } catch (err) {
      return res.status(err.statusCode || 400).json({ error: err.message });
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    const writeEvent = (event, data) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await agentClient.streamAgents(
        payload,
        async ({ event, data }) => {
          if (event === "run_completed") {
            const saved = await store.saveRun(data);
            writeEvent("run_completed", saved);
          } else {
            writeEvent(event, data);
          }
        },
        controller.signal
      );
    } catch (err) {
      if (err.name !== "AbortError") {
        writeEvent("run_error", { error: err.message || "Stream interrupted" });
      }
    } finally {
      res.end();
    }
  });

  app.patch("/api/runs/:runId/tasks/:taskId", async (req, res, next) => {
    try {
      const status = req.body?.status;
      const updated = await store.updateTaskStatus(
        req.params.runId,
        req.params.taskId,
        status
      );
      if (!updated) {
        return res.status(404).json({ error: "Run not found." });
      }
      if (!updated.task) {
        return res.status(404).json({ error: "Task not found." });
      }
      res.json(updated);
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/knowledge", async (_req, res, next) => {
    try {
      const docs = await agentClient.listKnowledge();
      res.json({ docs });
    } catch (err) {
      next(err);
    }
  });

  app.post("/api/knowledge", async (req, res, next) => {
    try {
      const created = await agentClient.addKnowledge(req.body);
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  app.delete("/api/knowledge/:docId", async (req, res, next) => {
    try {
      const deleted = await agentClient.deleteKnowledge(req.params.docId);
      res.json(deleted);
    } catch (err) {
      next(err);
    }
  });

  app.use((err, _req, res, _next) => {
    const status = err.statusCode || 502;
    res.status(status).json({ error: err.message || "Gateway error" });
  });

  return app;
}
