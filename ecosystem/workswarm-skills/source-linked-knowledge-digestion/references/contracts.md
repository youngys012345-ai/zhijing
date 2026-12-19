# Zhijing digestion preview contract

## Endpoint

`POST /api/knowledge-digests/preview`

The endpoint returns review candidates and does not commit graph changes. The Skill must call the Zhijing application endpoint, not the private openJiuwen sidecar endpoint.

## Request

```json
{
  "jobId": "digest-stable-retry-id",
  "providerId": "deepseek",
  "modelId": "deepseek-flash",
  "conversations": [
    {
      "id": "conversation-1",
      "title": "Conversation title",
      "messages": [
        { "id": "message-1", "role": "user", "text": "..." },
        { "id": "message-2", "role": "assistant", "text": "..." }
      ]
    }
  ],
  "sourceDocuments": [],
  "knowledge": {
    "nodes": [],
    "documents": {},
    "aliases": {}
  }
}
```

Required fields:

- `providerId` and `modelId`: must match a model enabled by the Zhijing server.
- `conversations`: at least one conversation with valid messages.
- `knowledge.nodes`, `knowledge.documents`, and `knowledge.aliases`: the current graph context; empty values are valid for a new graph.

Recommended field:

- `jobId`: use a stable value matching `digest-[a-z0-9-]{8,100}` when retrying the same request so the server can reuse its safe checkpoint prefix.

Optional fields:

- `sourceDocuments`: document-derived sources selected by the user.
- `contextWindowTokens`: explicit model context window override supported by the server.
- `apiKey`: supported by the endpoint but should not be stored in Skill files. Prefer server-side provider configuration.

Boundaries enforced by Zhijing:

- A single source item over 60,000 characters is rejected instead of silently truncated.
- Oversized batches are rejected and should be split into user-visible batches.
- Stable conversation/message IDs are required for useful evidence provenance.

## Successful response invariants

The client validates these top-level fields:

```json
{
  "status": "preview",
  "orchestration": {
    "mode": "required",
    "framework": "openjiuwen",
    "runs": [
      {
        "frameworkVersion": "0.1.22",
        "workflowId": "...",
        "durationMs": 123,
        "events": ["workflow_started", "llm_extraction_completed", "workflow_completed"]
      }
    ]
  },
  "candidates": []
}
```

Each candidate must contain a non-empty `evidence` array. Evidence items should identify the source with `conversationId` and `messageId`, and retain the exact source `quote`. The response may also contain warnings, chunk statistics, risk labels, graph targets, and knowledge-card content.

The run trace is operational metadata only. It must not contain chain-of-thought, source content, credentials, or hidden prompts.

## Authentication

When `DEMO_AUTH_ENABLED=true`, the endpoint requires the valid Zhijing demo session cookie. Set the complete Cookie request header in `ZHIJING_DEMO_COOKIE`. Keep it in process environment only and never commit it.

## Failure handling

- `401 DEMO_AUTH_REQUIRED`: obtain a valid demo session through Zhijing's login screen, then pass its Cookie header through the environment.
- `400 MODEL_CONFIGURATION_REQUIRED` or `MODEL_NOT_AVAILABLE`: select an enabled server model.
- `413 SOURCE_ITEM_TOO_LARGE` or `DIGEST_TOO_LARGE`: split the selected sources and keep the split visible to the user.
- `502/503 WORKFLOW_FAILED`, `OPENJIUWEN_NOT_CONFIGURED`, or network errors: report that openJiuwen execution was unavailable. Do not silently fall back.
- A response with `orchestration.framework` other than `openjiuwen`, no run trace, or evidence-free candidates is invalid for this Skill even if HTTP status is 200.
