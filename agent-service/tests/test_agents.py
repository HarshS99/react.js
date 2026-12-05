from __future__ import annotations

import shutil
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app
from app.tools import safe_calculate


class AgentServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = Path(tempfile.mkdtemp(prefix="almanet-kb-"))
        src_kb = Path(__file__).resolve().parent.parent / "knowledge"
        for md_file in src_kb.glob("*.md"):
            shutil.copy2(md_file, self.tmp_dir / md_file.name)
        self.app = create_app(knowledge_dir=self.tmp_dir, step_delay_s=0.0)
        self.client = TestClient(self.app)

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp_dir, ignore_errors=True)

    def test_health_and_builtin_knowledge(self) -> None:
        health = self.client.get("/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()["status"], "ok")
        self.assertGreaterEqual(health.json()["docs_count"], 3)

        docs = self.client.get("/knowledge").json()
        self.assertTrue(any(d["source"] == "builtin" for d in docs))

    def test_safe_calculator_and_injection_rejection(self) -> None:
        value, trace = safe_calculate("4000 * 0.15 / 1000000 + 1200 * 0.60 / 1000000")
        self.assertAlmostEqual(value, 0.00132, places=6)
        self.assertEqual(trace.status, "success")

        with self.assertRaises(ValueError):
            safe_calculate("__import__('os').system('echo unsafe')")

    def test_multi_agent_run_executes_all_four_stages_and_tools(self) -> None:
        resp = self.client.post(
            "/agents/run",
            json={
                "goal": "Design a Next.js, Node.js, and Python multi-agent system and calculate 4000 * 0.15 / 1000000 + 1200 * 0.60 / 1000000",
                "mode": "local",
                "context_notes": "Target deadline is Dec 7. Prioritize SSE streaming and automated tests.",
                "max_tasks": 5,
            },
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()

        self.assertEqual([s["agent"] for s in data["steps"]], ["planner", "researcher", "critic", "synthesizer"])
        self.assertGreaterEqual(len(data["citations"]), 1)
        self.assertGreaterEqual(len(data["tasks"]), 3)
        self.assertIn("0.00132", " ".join(data["key_findings"]))
        self.assertGreaterEqual(data["verification"]["confidence"], 0.6)

    def test_add_search_and_delete_user_knowledge_doc(self) -> None:
        created = self.client.post(
            "/knowledge",
            json={
                "title": "Almanet Custom Architecture Spec",
                "content": "Almanet uses FastAPI on port 8000, Express on port 4000, and Next.js on port 3000 with quantum-cache-x9.",
                "tags": ["almanet", "spec"],
            },
        )
        self.assertEqual(created.status_code, 201)
        doc_id = created.json()["id"]

        run_resp = self.client.post(
            "/agents/run",
            json={"goal": "Explain quantum-cache-x9 in Almanet", "mode": "local"},
        )
        self.assertEqual(run_resp.status_code, 200)
        cited_ids = [c["doc_id"] for c in run_resp.json()["citations"]]
        self.assertIn(doc_id, cited_ids)

        deleted = self.client.delete(f"/knowledge/{doc_id}")
        self.assertEqual(deleted.status_code, 200)

    def test_sse_stream_emits_lifecycle_events(self) -> None:
        with self.client.stream(
            "POST",
            "/agents/stream",
            json={"goal": "Evaluate AI agent metrics and latency", "mode": "local"},
        ) as resp:
            self.assertEqual(resp.status_code, 200)
            body = "".join(resp.iter_text())
        self.assertIn("event: run_started", body)
        self.assertIn("event: agent_started", body)
        self.assertIn("event: tool_call", body)
        self.assertIn("event: agent_completed", body)
        self.assertIn("event: run_completed", body)


if __name__ == "__main__":
    unittest.main()
