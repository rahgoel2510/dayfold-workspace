# 04 — API Integrations Specification: Dayfold

## 1. Microsoft 365 Integration (Microsoft Graph API)

### Authentication: OAuth 2.0 PKCE Flow
- Authority endpoint: Microsoft login v2.0 authorize
- Client Type: Public Client Application (Desktop Native)
- Callback Listener: Local loopback address (e.g. localhost:PORT/auth/callback)
- Required Delegated Scopes:
  - Mail.ReadWrite (access unread emails, mark read on clear)
  - Chat.Read (access 1-on-1 and group chats in Teams)
  - ChannelMessage.Read.All (access mentions in channels)
  - offline_access (retrieve refresh tokens)

### Endpoints and Sync Logic
- Outlook Mail Delta Sync:
  - Resource: /me/mailFolders/inbox/messages/delta
  - Fields selected: id, subject, sender, receivedDateTime, isRead, importance, bodyPreview
  - Store delta link on response to query changes only.
- Teams Mentions and Unread Chats:
  - Resource: /me/chats with lastMessagePreview expanded.
  - Deep link format: msteams link to message id.

---

## 2. Slack Integration (Slack Web API)

### Authentication: OAuth 2.0 User Scopes
- Authorize endpoint: Slack oauth authorize
- Scopes:
  - channels:history (read public channel messages)
  - groups:history (read private channels)
  - im:history (read direct messages)
  - mpim:history (read multi-person direct messages)
  - users:read (resolve user identifiers)

### Sync Logic:
- Conversations list: conversations.list with types public_channel, private_channel, im, mpim.
- Incremental history: conversations.history with channel parameter and oldest timestamp.
- Deep link format: slack channel and message timestamp reference.
