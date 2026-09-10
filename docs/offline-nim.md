# Fully offline server (open-weights)

SIH26171 allows cloud models during SIH but wants an offline-deployable path.
NVIDIA NIM ships the same open-weights models as self-hosted containers exposing
the **same OpenAI-compatible API**, so switching is a config change.

## During SIH (cloud NIM)

`.env`:

```
NIM_API_KEY=nvapi-...           # free tier from https://build.nvidia.com/settings
NIM_BASE_URL=https://integrate.api.nvidia.com/v1
NIM_MODEL=meta/llama-3.1-70b-instruct
```

## Fully offline (self-hosted NIM / vLLM / Ollama)

Run an open-weights model locally, then point the server at it:

```
NIM_BASE_URL=http://127.0.0.1:8001/v1
NIM_API_KEY=not-used
NIM_MODEL=meta/llama-3.1-8b-instruct
```

Any OpenAI-compatible local server works (NIM container, vLLM `--api-server`,
Ollama's `/v1`). No application code changes - `server/app/nim_client.py` only
reads these env vars.

## No key at all

If `NIM_API_KEY` is unset/placeholder, the server uses the deterministic
heuristic planner (`_heuristic_action`) so the demo still runs end-to-end.
