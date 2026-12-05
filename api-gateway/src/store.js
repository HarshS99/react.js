import fs from "node:fs/promises";
import path from "node:path";

const VALID_STATUSES = new Set(["todo", "in_progress", "done"]);

export class RunStore {
  constructor(filePath) {
    this.filePath = filePath;
    this._writeQueue = Promise.resolve();
  }

  async _ensureDir() {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
  }

  async _readRaw() {
    try {
      const content = await fs.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(content);
      return Array.isArray(parsed.runs) ? parsed : { runs: [] };
    } catch (err) {
      if (err && err.code === "ENOENT") {
        return { runs: [] };
      }
      return { runs: [] };
    }
  }

  async _writeRaw(data) {
    await this._ensureDir();
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), "utf8");
    await fs.rename(tmpPath, this.filePath);
  }

  _enqueue(task) {
    const next = this._writeQueue.then(task, task);
    this._writeQueue = next.catch(() => {});
    return next;
  }

  async listRuns() {
    const data = await this._readRaw();
    return data.runs;
  }

  async getRun(runId) {
    const data = await this._readRaw();
    return data.runs.find((run) => run.run_id === runId) || null;
  }

  async saveRun(runRecord) {
    return this._enqueue(async () => {
      const data = await this._readRaw();
      const record = {
        ...runRecord,
        created_at: runRecord.created_at || new Date().toISOString(),
      };
      const existingIndex = data.runs.findIndex((r) => r.run_id === record.run_id);
      if (existingIndex >= 0) {
        data.runs[existingIndex] = record;
      } else {
        data.runs.unshift(record);
      }
      data.runs = data.runs.slice(0, 50);
      await this._writeRaw(data);
      return record;
    });
  }

  async updateTaskStatus(runId, taskId, status) {
    if (!VALID_STATUSES.has(status)) {
      const error = new Error(`Invalid task status: ${status}`);
      error.statusCode = 400;
      throw error;
    }

    return this._enqueue(async () => {
      const data = await this._readRaw();
      const run = data.runs.find((r) => r.run_id === runId);
      if (!run) {
        return null;
      }
      const task = (run.tasks || []).find((t) => t.id === taskId);
      if (!task) {
        return { run, task: null };
      }
      task.status = status;
      await this._writeRaw(data);
      return { run, task };
    });
  }

  async deleteRun(runId) {
    return this._enqueue(async () => {
      const data = await this._readRaw();
      const initialLength = data.runs.length;
      data.runs = data.runs.filter((r) => r.run_id !== runId);
      if (data.runs.length === initialLength) {
        return false;
      }
      await this._writeRaw(data);
      return true;
    });
  }
}
