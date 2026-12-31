# Read-only routine digest definitions

Digest definitions are stored separately from executable bot routines. Their source bindings are restricted to approved read-only GET actions; they do not contain a prompt or any write action.

Example definitions (replace IDs with authorized account values):

```json
[
  {
    "name": "Daily health and reply digest",
    "schedule": "0 8 * * *",
    "timezone": "America/Los_Angeles",
    "sources": ["api_ghl_ops.php?action=health", "api_metrics.php?action=summary&days=7"]
  },
  {
    "name": "Weekly cohort report",
    "schedule": "0 9 * * 1",
    "timezone": "America/Los_Angeles",
    "sources": ["api_metrics.php?action=cohorts&days=30", "api_ghl_ops.php?action=agent_dashboard&days=30"]
  }
]
```
