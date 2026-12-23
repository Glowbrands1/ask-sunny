# 23 Dec 2026: the Claude track in AI Training is for named people only

Madeline asked that only the people she named have the Claude training in Ask
Sunny, Ask Bubbles and the Leadership Hub. The same change is in all three.

- Ask Sunny and Ask Bubbles: the same code (`src/lib/ai-training/track-access.ts`)
  and the same list, `AI_TRAINING_CLAUDE_VIEWER_EMAILS`, set per deployment.
  Unset means the AI Training editors only.
- Leadership Hub: its database decides (`ai_training.track_viewers`).
- The other tracks stay open to everyone with View AI training.
