# Words I can check on the board

1. Every lesson agrees with the verified line, the player’s colour, the position and my actual history.

## Acceptance

Give the coach the full KataGo reading (get_katago_reading data supplied up front), top
five, leads, ownership changes and colour-labelled principal variations. Include
captures, atari, ko captures and retakes, and true orthogonal attachments. Let it
consult get_recent_games and get_recurring_blunders read-only for my D1 records.
Validate recommendations against the right side of the line. Reject invented points,
figures, variations and history. Retry once then suppress invalid prose and keep the
verified line. No stock filler. Use at most two short sentences pitched to my level.
