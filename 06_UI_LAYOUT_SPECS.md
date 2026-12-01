# 06 — UI & Plan Layout Specification: Dayfold

## 1. The Plan Format Layout
The Dayfold workspace is organized into a cohesive 3-column "Daily Plan" board:

```text
+---------------------------------------------------------------------------------------+
|  DAYFOLD                                            [Quick Capture Ctrl+Shift+Space]  |
+---------------------------------------------------------------------------------------+
|  Column 1: Urgent Clearance   |  Column 2: Action Items on Me |  Column 3: Thoughts   |
|  (Count: 3 urgent)            |  (Count: 5 pending)           |  (Brain dump & notes) |
|                               |                               |                       |
|  [!] Email from VP of Ops     |  [ ] Prepare Q3 budget doc    |  + Add quick thought  |
|      "Need review by 2 PM"    |      Due: Today, 5:00 PM      |  -------------------  |
|      [Clear] [Defer] [-> Task]|      Source: Outlook (VP Ops) |  - Call accountant re |
|                               |                               |    tax filing receipt |
|  [!] Slack DM from Alex       |  [ ] Review PR #342 (Auth)    |                       |
|      "Prod cluster alert"     |      Source: Slack (#eng)     |  - Research local     |
|      [Clear] [Defer] [-> Task]|                               |    Tauri sqlite sync  |
|                               |  [ ] Confirm dentist appt     |                       |
|  [!] Teams Chat: Marketing    |      Origin: Manual Thought   |                       |
|      "Launch deck feedback"   |                               |                       |
|      [Clear] [Defer] [-> Task]|                               |                       |
+---------------------------------------------------------------------------------------+
```

## 2. Key UX Interactions
1. **Clear Message**: Dismisses the card with a micro-animation. Automatically triggers mark-as-read on Outlook or Slack.
2. **Defer Message**: Prompts: "Snooze until: +1 hour, +3 hours, Tomorrow 9 AM, Custom". Reappears at selected time.
3. **Promote to Action Item**: Clicking `[-> Task]` moves the item into Column 2 with pre-filled title and link.
4. **Quick Thoughts Bar**: Supports markdown checkboxes (`- [ ]`) and instant inline editing.
5. **Global Quick Capture**: Pressing `Ctrl/Cmd + Shift + Space` brings up a compact modal over any active desktop app. Pressing `Enter` adds the item immediately to Dayfold.
