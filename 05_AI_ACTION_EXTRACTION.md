# 05 — Action Item & Urgency Extraction Engine: Dayfold

## 1. Pipeline Overview
When new messages arrive via delta sync, they pass through a lightweight two-stage triage pipeline:
1. **Rule-Based Pre-filter**: Discard automated newsletters, notifications, and non-actionable broadcast emails.
2. **LLM Extraction Agent**: Evaluate urgency and extract concrete commitments assigned to the user.

---

## 2. LLM Prompt Template (Amazon Bedrock / Local Model)

```text
You are an executive assistant inside the Dayfold desktop application.
Analyze the following communication snippet and determine if there is an urgent matter or an action item requested of the user.

User Name: {{USER_NAME}}
User Email: {{USER_EMAIL}}
Platform: {{PLATFORM}} (Outlook, Teams, Slack)
Sender: {{SENDER_NAME}}
Subject / Context: {{CONTEXT}}
Message Content:
"""
{{MESSAGE_BODY}}
"""

Respond ONLY with valid JSON conforming to this schema:
{
  "is_urgent": boolean,
  "urgency_score": number (0 to 10),
  "urgency_reason": string or null,
  "action_items": [
    {
      "title": string,
      "due_date_iso": string or null,
      "priority": "urgent" | "high" | "medium" | "low"
    }
  ]
}
```

---

## 3. Fallback Heuristics (Offline Mode)
When offline or if Bedrock is not configured, Dayfold falls back to regex and metadata heuristics:
- If message has `importance: high` -> `is_urgent = true` (urgency_score = 9)
- If sender is marked in VIP contact list -> boost priority by 2 levels.
- Keywords matched: `"by EOD"`, `"by tomorrow"`, `"urgent"`, `"action required"`, `"please review"`.
- Extracted item title defaults to email subject or chat snippet with detected deadline.
