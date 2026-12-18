# View fixtures (owner: B)

Hand-written `View` JSON that matches `engine/src/types.ts`, so the client can be built before the engine is ready.
Suggested set (5 files):

1. `thief-start.json`: Thief view at the start of a round, no opponent, no alarms.
2. `guard-start.json`: Guard view at the start of a round.
3. `guard-alarm.json`: Guard view with a ringing alarm and an `alarm_trigger` event.
4. `thief-lantern.json`: Thief view on a lantern turn (radius 7, `self` in the middle).
5. `guard-empty-alarm.json`: Guard view with an `empty` alarm and an `alarm_empty` event.

When A's `viewFor` works, A adds a script that dumps real views over these.
