<div align="center">

# Hybrid Agents

### A pixel-art office for organizing AI agents, tasks, and model providers.

[![Rust](https://img.shields.io/badge/Rust-2024-000000?style=for-the-badge&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![SQLite](https://img.shields.io/badge/SQLite-local_data-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![GitHub](https://img.shields.io/badge/GitHub-Hybrid--Agents-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/xXDavisitoXx/Hybrid-Agents)
[![License](https://img.shields.io/badge/License-not_specified-lightgrey?style=for-the-badge)](#)
[![Status](https://img.shields.io/badge/Status-early%20development-orange?style=for-the-badge)](#)

<br />

![Hybrid Agents office dashboard](Images/Cover/office.png)

**Create a team. Give agents a role. Assign work and follow the results in a shared virtual office.**

[Get started](#quick-start) · [Features](#what-it-does) · [Architecture](#how-it-is-built) · [Configuration](#configuration)

</div>

---

## What it does

Hybrid Agents is a self-hosted web app for managing AI agents through a small, visual office. Each agent has a name, role, model provider, model, and output-token limit. Assign tasks to agents, optionally connect tasks through dependencies, and inspect their status and results from a task board.

The office is more than a dashboard: characters move around the 2D Canvas scene to reflect activity. Projects keep their own office layout, agents, and task history. The app can work with local model servers or an HTTPS API that supports the Chat Completions format.

## What you can do

- **Build a team:** add agents, choose their pixel-art avatars, and define their roles and instructions.
- **Assign and track work:** create tasks, select an agent, add an optional dependency, and review status and output.
- **Choose how work starts:** keep an agent manual or enable its autonomous mode for eligible queued tasks.
- **Use the models you have:** connect llama.cpp, Ollama, or a configured Chat Completions-compatible HTTPS API.
- **Manage providers:** create named local or HTTPS connections in the Proveedores tab, check their status, and assign them to agents. API keys are stored in the local SQLite database and are never returned by the API or configuration export.
- **Organize by project:** create separate project offices with their own agents, tasks, and layouts.
- **Work with files:** assign an existing server-side folder to each office and optionally override it per agent. Agents can list folders and read or write text files there when their model supports tool calls.
- **Move your configuration:** export your offices, layouts, and agent profiles as JSON, then import them as new offices. Task history is not included.
- **Customize the office scene:** edit the layout and watch the team move through it.
- **Run it locally:** the Rust server serves the web app, uses SQLite for persistence, and provides HTTPS with a local certificate.

## Screenshots

### Create and configure an agent

Choose an avatar, set the agent's role, select a provider and model, and configure the output-token limit.

![New agent form](Images/Cover/new-agent.png)

### Manage an agent

Open an agent's menu to assign work, edit its profile, switch autonomous mode, or review its tasks.

![Agent actions menu](Images/Cover/char-menu.png)

### Assign a task

Choose the responsible agent, describe the requested result, optionally select a prior delivery as a dependency, and choose how the task can start.

![New task form](Images/Cover/new-task.png)

## Quick start

### Requirements

- [Rust](https://www.rust-lang.org/tools/install) with Cargo (edition 2024 toolchain)
- A modern browser
- Optional: a running llama.cpp or Ollama server, or an HTTPS Chat Completions-compatible API

Node.js is only needed when changing the TypeScript frontend. The compiled browser files are already included in the repository.

### Run the server

```bash
git clone https://github.com/xXDavisitoXx/Hybrid-Agents.git
cd Hybrid-Agents
cargo run --locked
```

On first launch, the terminal prints a one-time setup code. Open **https://127.0.0.1:8443**, enter that code, and create the administrator account. The server generates a self-signed local certificate, so your browser may show a certificate warning until you trust it. Check the certificate fingerprint printed by the server before trusting it.

The server listens on localhost during initial setup. After setup, it uses the configured listen address. To run the recovery mode on localhost, use:

```bash
cargo run --locked -- --localhost
```

To change the local port on first setup, set `HYBRID_LOCAL_PORT` (default: `8443`).

During initial setup, enter the console code, then type the absolute path of an existing directory on the server or select it with **Browse**. This directory is saved as the shared workspace for offices. Enter the first office’s name to create its folder and its default room folders. Later offices use the same parent directory. The default is the `workspaces` folder inside `HYBRID_DATA`. If `HYBRID_WORKSPACE_ROOT` is set, the directory chosen in setup must be inside that configured root. The **Workspace** button in the editor lets you change an existing office’s folder, and agent profiles allow an optional folder override. Imported configurations retain their paths, which must exist inside an allowed directory on the server. Older configurations without paths use the current office folder when imported.

Agents can list up to 100 entries per operation and read or create or replace UTF-8 text files of up to 32 KB. Paths must be relative to the assigned folder; symbolic links are rejected. Each task allows up to eight file operations. Changes are written directly, and successful task results list the files written. The app does not execute commands, delete files, or create directories. Use a dedicated folder for each office if you want to limit what its agents can change.

## Connect a model provider

Create or edit an agent in the app and select a provider and model.

| Provider | Default endpoint | Configuration |
| --- | --- | --- |
| llama.cpp | `http://127.0.0.1:8080/v1` | Start a llama.cpp server with its OpenAI-compatible API. Optional key: `HYBRID_LLAMA_KEY`. |
| Ollama | `http://127.0.0.1:11434/api` | Start Ollama locally. Optional key: `HYBRID_OLLAMA_KEY`. |
| Compatible HTTPS API | Set by `HYBRID_API_URL` | Base HTTPS URL including the API version prefix, plus `HYBRID_API_KEY`. |

Example for a compatible API:

```bash
export HYBRID_API_URL="https://api.example.com/v1"
export HYBRID_API_KEY="your-key"
cargo run --locked
```

Keep provider credentials in the server environment. When using the compatible API, task instructions, the selected prior delivery, and any file contents the agent reads are sent to that external service. Local inference depends on your separately installed model server and its configuration. File operations require a provider and model that support tool calls; llama.cpp may need a tool-compatible chat template and `--jinja`.

## How it is built

```mermaid
flowchart LR
    Browser[Browser<br/>HTML · CSS · TypeScript · Canvas 2D]
    Server[Rust server<br/>Axum · Tokio · HTTPS]
    Store[(SQLite<br/>users · projects · agents · tasks)]
    Models[Model providers<br/>llama.cpp · Ollama · HTTPS API]

    Browser <-->|JSON over HTTPS| Server
    Server <--> Store
    Server -->|model requests| Models
    Models -->|responses| Server
```

| Layer | Technologies | Responsibility |
| --- | --- | --- |
| Server | Rust, Tokio, Axum, rustls | HTTPS, authentication, API, task processing, and serving the bundled frontend. |
| Persistence | SQLite via rusqlite | Stores users, projects, office state, agents, tasks, and results. |
| Frontend | TypeScript, HTML, CSS, Canvas 2D | Interactive office, agent controls, project selection, and task board. |
| Model connections | llama.cpp, Ollama, compatible HTTPS API | Runs agent requests against a selected provider and model. |

The frontend is written in `frontend/` and compiled to JavaScript in `web/`. Rust embeds the web files into the server binary, so Node.js is not needed to run the app.

## Develop the frontend

```bash
npm install
npm run build
cargo run --locked
```

Edit the TypeScript sources in `frontend/`. `npm run build` updates the compiled JavaScript in `web/`; restart the Rust server so it embeds the refreshed files.

| Path | Purpose |
| --- | --- |
| `src/` | Rust server, provider integrations, persistence, and security |
| `frontend/` | TypeScript application, Canvas office, and shared types |
| `web/` | Browser assets served by the Rust executable |
| `docs/` | Project documentation |
| `Images/Cover/` | Screenshots used in this README |

## Configuration and data

| Variable / option | Purpose |
| --- | --- |
| `HYBRID_DATA` | Selects the directory for the SQLite database, TLS certificate, and key. On Unix, use a private directory with mode `700`. |
| `HYBRID_WORKSPACE_ROOT` | Optional existing directory containing all allowed office workspaces. Defaults to the `workspaces` folder inside `HYBRID_DATA`. |
| `HYBRID_LOCAL_PORT` | Sets the localhost port during first setup; defaults to `8443`. |
| `HYBRID_LLAMA_KEY` | Optional key sent to the local llama.cpp endpoint. |
| `HYBRID_OLLAMA_KEY` | Optional key sent to the local Ollama endpoint. |
| `HYBRID_API_URL` | HTTPS base URL for a Chat Completions-compatible API; include its version prefix. |
| `HYBRID_API_KEY` | Credential for the configured compatible API. |
| `--localhost` | Starts in localhost recovery mode. |

Task records and results are stored in SQLite without application-level encryption. Back up the data directory if you need to preserve your projects.

## Current scope

Hybrid Agents is in early development. Task execution is currently a single-request queue, and each agent request has a configured output-token limit. Pausing prevents the next queued request from starting; cancellation may not stop work already processed by a provider. Agents can read and write bounded text files in their workspace but cannot execute commands. If a task fails after a file write, the file may already have changed; inspect the workspace before retrying. See [`docs/PLAN.md`](docs/PLAN.md) for the broader project plan and future ideas.

## Contributing

Issues and pull requests are welcome. Please include a concise description of the change and steps to reproduce or review it. Keep documentation aligned with the current implementation.

## License

No license is currently specified. Add a license before reusing or redistributing this project.
