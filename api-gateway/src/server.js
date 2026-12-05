import path from "node:path";
import { fileURLToPath } from "node:url";

import { createAgentClient } from "./agentClient.js";
import { createGatewayApp } from "./app.js";
import { RunStore } from "./store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const AGENT_SERVICE_URL =
  process.env.AGENT_SERVICE_URL || "http://127.0.0.1:8000";
const STORE_PATH =
  process.env.STORE_PATH || path.join(__dirname, "..", "data", "store.json");

const store = new RunStore(STORE_PATH);
const agentClient = createAgentClient({ baseUrl: AGENT_SERVICE_URL });
const app = createGatewayApp({ store, agentClient });

app.listen(PORT, () => {
  console.log(
    `[api-gateway] Listening on http://127.0.0.1:${PORT} -> agent-service: ${AGENT_SERVICE_URL}`
  );
});
