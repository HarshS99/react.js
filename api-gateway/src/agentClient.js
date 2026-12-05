async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });

  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { detail: text };
    }
  }

  if (!response.ok) {
    const err = new Error(body?.detail || `Upstream error (${response.status})`);
    err.statusCode = response.status;
    throw err;
  }
  return body;
}

export function parseSseChunk(buffer) {
  let remaining = buffer.replace(/\r\n/g, "\n");
  const events = [];
  let boundary = remaining.indexOf("\n\n");

  while (boundary !== -1) {
    const rawBlock = remaining.slice(0, boundary);
    remaining = remaining.slice(boundary + 2);

    let eventName = "message";
    const dataLines = [];
    for (const line of rawBlock.split("\n")) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length > 0) {
      const joined = dataLines.join("\n");
      try {
        events.push({ event: eventName, data: JSON.parse(joined) });
      } catch {
        events.push({ event: eventName, data: { raw: joined } });
      }
    }

    boundary = remaining.indexOf("\n\n");
  }

  return { events, remaining };
}

export function createAgentClient({ baseUrl }) {
  const root = baseUrl.replace(/\/+$/, "");

  return {
    getHealth() {
      return requestJson(`${root}/health`);
    },

    listKnowledge() {
      return requestJson(`${root}/knowledge`);
    },

    addKnowledge(payload) {
      return requestJson(`${root}/knowledge`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },

    deleteKnowledge(docId) {
      return requestJson(`${root}/knowledge/${encodeURIComponent(docId)}`, {
        method: "DELETE",
      });
    },

    runAgents(payload) {
      return requestJson(`${root}/agents/run`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },

    async streamAgents(payload, onEvent, signal) {
      const response = await fetch(`${root}/agents/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal,
      });

      if (!response.ok || !response.body) {
        const errText = await response.text().catch(() => "");
        const err = new Error(errText || `Agent stream failed (${response.status})`);
        err.statusCode = response.status || 502;
        throw err;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parsed = parseSseChunk(buffer);
        buffer = parsed.remaining;
        for (const evt of parsed.events) {
          await onEvent(evt);
        }
      }

      if (buffer.trim()) {
        const parsed = parseSseChunk(`${buffer}\n\n`);
        for (const evt of parsed.events) {
          await onEvent(evt);
        }
      }
    },
  };
}
