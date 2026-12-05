import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";

import { parseSseChunk } from "../src/agentClient.js";
import { createGatewayApp } from "../src/app.js";
import { RunStore } from "../src/store.js";

function createMockAgentClient({ healthy = true } = {}) {
  const sampleRun = {
    run_id: "run-test001",
    goal: "Design full-stack AI agent dashboard",
    provider: "local-multi-agent-engine",
    executive_summary: "Grounded summary from mock multi-agent service.",
    key_findings: ["Finding 1: SSE streaming keeps pipeline steps responsive."],
    citations: [
      {
        doc_id: "agent_architectures",
        title: "Multi-Agent Architecture Patterns",
        snippet: "Splits reasoning across Planner, Researcher, Critic, and Synthesizer.",
        score: 3.5,
      },
    ],
    verification: {
      confidence: 0.85,
      grounded_claims: 2,
      total_subquestions: 2,
      answered_subquestions: 2,
      coverage_notes: "Verified 1 citation.",
      gaps: [],
    },
    tasks: [
      {
        id: "task-1",
        title: "Build Next.js UI",
        priority: "high",
        owner_role: "Frontend",
        status: "todo",
      },
    ],
    steps: [
      {
        agent: "planner",
        title: "Planner Agent",
        status: "completed",
        summary: "Planned 2 sub-questions.",
        duration_ms: 1.2,
        tool_calls: [],
        details: {},
      },
    ],
    total_duration_ms: 14.5,
  };

  const docs = [
    {
      id: "agent_architectures",
      title: "Multi-Agent Architecture Patterns",
      content: "Sample content",
      tags: ["agent"],
      source: "builtin",
      word_count: 2,
    },
  ];

  return {
    async getHealth() {
      if (!healthy) {
        throw new Error("Connection refused");
      }
      return { status: "ok", provider: "local-multi-agent-engine", docs_count: docs.length };
    },
    async listKnowledge() {
      return docs;
    },
    async addKnowledge(payload) {
      const created = {
        id: "user-doc-1",
        ...payload,
        source: "user",
        word_count: payload.content.split(/\s+/).length,
      };
      docs.push(created);
      return created;
    },
    async deleteKnowledge(docId) {
      return { deleted: docId };
    },
    async runAgents(payload) {
      return { ...sampleRun, goal: payload.goal };
    },
    async streamAgents(payload, onEvent) {
      await onEvent({ event: "run_started", data: { run_id: "run-stream001", goal: payload.goal } });
      await onEvent({ event: "agent_completed", data: { agent: "planner", status: "completed" } });
      await onEvent({ event: "run_completed", data: { ...sampleRun, run_id: "run-stream001", goal: payload.goal } });
    },
  };
}

function invokeExpress(app, method, url, body = null) {
  return new Promise((resolve, reject) => {
    const socket = new PassThrough();
    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = url;
    req.headers = { host: "127.0.0.1" };

    let payloadStr = "";
    if (body !== null) {
      payloadStr = JSON.stringify(body);
      req.headers["content-type"] = "application/json";
      req.headers["content-length"] = String(Buffer.byteLength(payloadStr));
    }

    const res = new http.ServerResponse(req);
    const chunks = [];
    res.write = (chunk, encoding, cb) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      if (typeof cb === "function") cb();
      return true;
    };
    const origEnd = res.end.bind(res);
    res.end = (chunk, encoding, cb) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      }
      const text = Buffer.concat(chunks).toString("utf8");
      const result = {
        status: res.statusCode,
        headers: res.getHeaders(),
        text,
        json() {
          return JSON.parse(text);
        },
      };
      origEnd(undefined, undefined, cb);
      resolve(result);
      return res;
    };

    app(req, res, (err) => {
      if (err) reject(err);
    });

    process.nextTick(() => {
      if (payloadStr) {
        req.push(payloadStr);
      }
      req.push(null);
    });
  });
}

async function createTestHarness(agentClient) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "almanet-gw-"));
  const store = new RunStore(path.join(tmpDir, "store.json"));
  const app = createGatewayApp({ store, agentClient });
  return {
    request: (method, url, body) => invokeExpress(app, method, url, body),
    cleanup: () => fs.rm(tmpDir, { recursive: true, force: true }),
  };
}

test("GET /api/health reports ok and degraded states accurately", async () => {
  const healthy = await createTestHarness(createMockAgentClient({ healthy: true }));
  try {
    const res = await healthy.request("GET", "/api/health");
    assert.equal(res.status, 200);
    const body = res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.agent_service.status, "ok");
  } finally {
    await healthy.cleanup();
  }

  const degraded = await createTestHarness(createMockAgentClient({ healthy: false }));
  try {
    const res = await degraded.request("GET", "/api/health");
    assert.equal(res.status, 200);
    const body = res.json();
    assert.equal(body.status, "degraded");
    assert.equal(body.agent_service.status, "unreachable");
  } finally {
    await degraded.cleanup();
  }
});

test("POST /api/runs validates input, saves run, and PATCH updates task status", async () => {
  const h = await createTestHarness(createMockAgentClient());
  try {
    const badRes = await h.request("POST", "/api/runs", { goal: "hi" });
    assert.equal(badRes.status, 400);

    const createRes = await h.request("POST", "/api/runs", {
      goal: "Design a multi-agent workflow",
    });
    assert.equal(createRes.status, 201);
    const created = createRes.json();
    assert.equal(created.run_id, "run-test001");
    assert.ok(created.created_at);

    const patchRes = await h.request(
      "PATCH",
      `/api/runs/${created.run_id}/tasks/task-1`,
      { status: "done" }
    );
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json().task.status, "done");

    const invalidPatch = await h.request(
      "PATCH",
      `/api/runs/${created.run_id}/tasks/task-1`,
      { status: "archived" }
    );
    assert.equal(invalidPatch.status, 400);
  } finally {
    await h.cleanup();
  }
});

test("POST /api/runs/stream forwards SSE events and persists completed run", async () => {
  const h = await createTestHarness(createMockAgentClient());
  try {
    const streamRes = await h.request("POST", "/api/runs/stream", {
      goal: "Stream research run end-to-end",
    });
    assert.equal(streamRes.status, 200);
    assert.match(streamRes.text, /event: run_started/);
    assert.match(streamRes.text, /event: agent_completed/);
    assert.match(streamRes.text, /event: run_completed/);

    const listRes = await h.request("GET", "/api/runs");
    const listBody = listRes.json();
    assert.equal(listBody.runs.length, 1);
    assert.equal(listBody.runs[0].run_id, "run-stream001");
  } finally {
    await h.cleanup();
  }
});

test("Knowledge endpoints proxy add, list, and delete cleanly", async () => {
  const h = await createTestHarness(createMockAgentClient());
  try {
    const addRes = await h.request("POST", "/api/knowledge", {
      title: "New Note",
      content: "Useful project context note",
      tags: ["note"],
    });
    assert.equal(addRes.status, 201);

    const listRes = await h.request("GET", "/api/knowledge");
    assert.equal(listRes.json().docs.length, 2);

    const delRes = await h.request("DELETE", "/api/knowledge/user-doc-1");
    assert.equal(delRes.status, 200);
  } finally {
    await h.cleanup();
  }
});

test("parseSseChunk handles fragmented CRLF SSE frames cleanly", () => {
  const part1 = "event: agent_started\r\ndata: {\"agent\":\"plan";
  const first = parseSseChunk(part1);
  assert.equal(first.events.length, 0);

  const part2 = `${first.remaining}ner\"}\r\n\r\nevent: run_completed\r\ndata: {"ok":true}\r\n\r\n`;
  const second = parseSseChunk(part2);
  assert.equal(second.events.length, 2);
  assert.equal(second.events[0].event, "agent_started");
  assert.deepEqual(second.events[0].data, { agent: "planner" });
  assert.equal(second.events[1].event, "run_completed");
  assert.deepEqual(second.events[1].data, { ok: true });
  assert.equal(second.remaining, "");
});
