---
'@stream-io/stream-agents-react': minor
'@stream-io/stream-agents': patch
---

Cards for an agent's questions and plans, and switching between voice and text.

- **Questions and plans (core).** `UserQuestions` and `TaskPlans` give a device a tool each: `ask_user` asks the person a question and waits for the answer, and `update_plan` keeps the agent's plan current. Register the tools with `questions.tool()` and `plans.tool()`. Each store keeps what its calls asked or wrote.
- **`ToolViews` slot.** The new slot of `AgentSessionComponentFactory` takes views for some tools' calls, by tool name, in place of the call's row.
- **Needs Input card.** `userQuestionViews(questions)` shows each question as a `NeedsInputCard`: one choice, several choices, or a written answer, with Skip where allowed. Once answered, the card stays as a receipt.
- **Task list.** `taskPlanViews(plans)` shows each turn's latest plan as an `AgentTaskList` checklist.
- **Voice switch.** `useVoiceSwitch(state)`, from `@stream-io/stream-agents-react/voice`, switches a written conversation to voice mode on the same session and back. Pass its `start` to the composer's `onStartVoice`.
