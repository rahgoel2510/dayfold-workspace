//! IPC DTOs. JSON shape must match `app/src/types.ts`.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Priority {
    Urgent,
    High,
    Medium,
    Low,
}

impl Priority {
    pub fn as_str(self) -> &'static str {
        match self {
            Priority::Urgent => "urgent",
            Priority::High => "high",
            Priority::Medium => "medium",
            Priority::Low => "low",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "urgent" => Some(Priority::Urgent),
            "high" => Some(Priority::High),
            "medium" => Some(Priority::Medium),
            "low" => Some(Priority::Low),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OriginType {
    Extracted,
    Thought,
}

impl OriginType {
    pub fn as_str(self) -> &'static str {
        match self {
            OriginType::Extracted => "extracted",
            OriginType::Thought => "thought",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "extracted" => Some(OriginType::Extracted),
            "thought" => Some(OriginType::Thought),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageDto {
    pub id: String,
    pub source_app: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel_or_folder: Option<String>,
    pub sender_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub subject: Option<String>,
    pub snippet: String,
    pub received_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub urgency_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deep_link: Option<String>,
    pub is_read: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionItemDto {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_message_id: Option<String>,
    pub origin_type: OriginType,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub due_date: Option<i64>,
    pub priority: Priority,
    pub is_completed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scheduled_start: Option<i64>,
    pub duration_minutes: i64,
    /// Manual position inside the priority group (lower first). None means not hand-ordered.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sort_order: Option<f64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatsDto {
    pub scanned: u32,
    pub unread: u32,
    pub read: u32,
    pub urgent: u32,
    pub action: u32,
    pub fyi: u32,
    pub days: u32,
    pub since: i64,
    pub generated_at: i64,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanStateDto {
    pub urgent_messages: Vec<MessageDto>,
    pub action_items: Vec<ActionItemDto>,
    pub thoughts: Vec<ActionItemDto>,
    pub fyi_messages: Vec<MessageDto>,
    pub action_messages: Vec<MessageDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stats: Option<SyncStatsDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateActionItemDto {
    pub id: Option<String>,
    pub title: String,
    pub notes: Option<String>,
    pub due_date: Option<i64>,
    pub priority: Option<Priority>,
    pub origin_type: OriginType,
    pub source_message_id: Option<String>,
    pub scheduled_start: Option<i64>,
    pub duration_minutes: Option<i64>,
}

/// Full replacement of a task's editable fields.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateActionItemDto {
    pub title: String,
    pub notes: Option<String>,
    pub due_date: Option<i64>,
    pub priority: Priority,
    pub scheduled_start: Option<i64>,
    pub duration_minutes: i64,
    pub sort_order: Option<f64>,
}

#[derive(Debug, Clone)]
pub struct NewAccount {
    pub id: String,
    pub provider: String,
    pub email: String,
    pub display_name: Option<String>,
}

#[derive(Debug, Clone)]
pub struct NewMessage {
    pub id: String,
    pub account_id: String,
    pub source_app: String,
    pub channel_or_folder: Option<String>,
    pub sender_name: String,
    pub sender_email: Option<String>,
    pub subject: Option<String>,
    pub snippet: String,
    pub received_at: i64,
    pub category: String,
    pub is_read: bool,
    pub urgency_reason: Option<String>,
    pub deep_link: Option<String>,
}
