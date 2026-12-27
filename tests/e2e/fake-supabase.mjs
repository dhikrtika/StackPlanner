import { createServer } from "node:http";
import { json } from "node:stream/consumers";

const projects = new Map();

createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, "http://127.0.0.1");
  const reply = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };

  try {
    if (pathname === "/") return reply(200, "ready");
    if (req.method === "PUT" && pathname === "/fixture") {
      const { id, data, failures } = await json(req);
      projects.set(id, { data, failures });
      return reply(204);
    }
    if (req.headers.apikey !== "test-only") return reply(401, { message: "Wrong key" });
    if (req.method === "POST" && pathname === "/rest/v1/rpc/create_project") {
      const { project_id, project_data } = await json(req);
      projects.set(project_id, { data: project_data, failures: 0 });
      return reply(204);
    }
    if (req.method === "GET" && pathname === "/rest/v1/rpc/get_project") {
      const project = projects.get(searchParams.get("project_id"));
      if (!project) return reply(200, []);
      if (project.failures > 0) {
        project.failures--;
        // A non-retriable response leaves retrying to the error boundary.
        return reply(400, { message: "Simulated read failure" });
      }
      return reply(200, [{ data: project.data }]);
    }
    reply(404, { message: "Unknown RPC" });
  } catch {
    reply(400, { message: "Invalid request" });
  }
}).listen(Number(process.argv[2]), "127.0.0.1");
