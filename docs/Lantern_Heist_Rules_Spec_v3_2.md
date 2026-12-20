# Lantern Heist: Rules Spec v3.2
> Revised from Rules Spec v3.1. Status: frozen for the build. Later changes come only from the balance test, one constant at a time, and each change bumps `CONFIG_VERSION`.

## 0. What changed from v3.1
 Topic              v3.1                              v3.2                        Why

 Guard movement     `GUARD_SPEED` 2 tiles per Move    `GUARD_SPEED` 1 tile per    Give the Guard a
                    (a 1-or-2-step path)              Move, plus a Leap: a        simple, readable
                                                       2-tile straight move       special instead of a
                                                       once every other turn      permanently faster
                                                       (1.5 tiles/turn pace)      walk

 `M7` catch reach    cp(P) <= 3 x `GUARD_SPEED`       One pick approach per      Leap-aware reach is
                    for every pick square             chest must be catchable    state-dependent; the
                                                       within `PICK_TURNS`-1     same pick square must
                                                       informed turns from BOTH   work whether the Guard
                                                       Leap cooldown states       starts ready or
                                                                                   recovering

## 1. What changed from v3
 Topic         v3                          v3.1                        Why

 Catch         Nearest pick square only,   Every pick square must      Chests block
 reach (`M7`)    path 4 to 7, ‘reach 7’      be catchable within 6       movement. A chest
                                           steps (catch-path rule)     at (7,2) has a far-side
                                                                       square (7,1) that
                                                                       needs 7 steps, so an
                                                                       informed camping
                                                                       Guard could never
                                                                       catch a Thief there

 Layouts       Any chest layout            Chests sit off the          Needed to pass `M7`.
 (`M3`)                                      centre’s axes               A chest at (6,2)
                                                                       passes, a chest at
                                                                       (7,2) fails

 Thief start   `THIEF_START_MIN` 8           6, with at least 10 valid   At 8, only 5 of 56
 (`M6`)                                      starts                      edge tiles qualified
                                                                       on a sample layout,
                                                                       so the spawn was
                                                                       nearly predictable

 Early ping    Turn 6                      Turn 5                      The first alarm can
                                                                       now come on turn 7

 Footprints    Core                        Optional, off by default    On the sample
 (`S6`)                                                                  layout, 56 of 60
                                                                       shortest Thief
                                                                       routes never enter a
                                                                       camping Guard’s
                                                                       vision

 Topic         v3                             v3.1                     Why

 Alarm         Free constant                  `ALARM_TURNS` =            A shorter alarm
 length                                       `PICK_TURNS`               lapses before the
                                                                       chest opens, which
                                                                       breaks `AL5`

 Decoy         Named as a lever, not          `DECOY_DELAY` defined      Makes the lever
 delay         defined                        (default 0)              testable

 Leak test     Everything hidden              Explicit allowed         `AL6` deliberately
                                              channels (`V7`)            gives the Guard a
                                                                       ringing or empty
                                                                       signal near a chest

 Tuning        ‘`ALARM_TURNS` down’             Removed                  A shorter alarm
 levers        listed as a fix for a strong                            reduces the Guard’s
               Thief                                                   information, so it
                                                                       most likely helps the
                                                                       Thief

 Build plan    None                           Section 13               Schedule, cut list
                                                                       and server choice

## 2. How to use this spec
 • Every rule has an ID (for example `AL3`). Section 12 lists a required test for each group,
   so the spec doubles as the engine’s test plan.
 • Names in CAPITALS are config constants (section 3). They live in one config file and
   are never hard-coded.
 • Grid distance = |dx| + |dy|. It ignores obstacles and is used for senses (vision, hints,
   empty check).
 • Path distance = the shortest walk around rocks, trees and chests (BFS). It is used for
   movement and map validation.
 • Coordinates are (x, y) from 0 to 14, origin top-left. ‘Next to’ means the 4 neighbours
   only (up, down, left, right).

## 3. Config constants
 Name              Default      Notes

 `GRID`              15           15 by 15 tiles

 `MAX_TURNS`         30           The Guard wins on timeout

 `TURN_SECONDS`      8            Decision window

 `REVEAL_MS`         1500         Pause after each resolution, no inputs

 `PICK_TURNS`        4            Consecutive picking turns to open a chest

 `ALARM_TURNS`       =            Alarm length in views. Derived, do not set
                   `PICK_TURNS`   separately

 `DECOY_DELAY`       0            Turns before a decoy alarm starts ringing

 `THIEF_SPEED`       1            Squares per Move

 `GUARD_SPEED`       1            Squares per Move (normal walking only)

 `GUARD_LEAP_DIST`   2            Tiles a Leap covers in one straight line

 `GUARD_LEAP_CD`     1            Recovery turns after a Leap (Leap ready
                                again on the turn after the recovery turn)

 `VISION_BASE`       2            Normal vision radius, both roles

 `LANTERN_THIEF`     7            Thief lantern radius

 `LANTERN_GUARD`     6            Guard lantern radius

 `THIEF_LANTERNS`    3            Per round

 `GUARD_LANTERNS`    5            Per round

 `DECOYS`            2            Per round, Thief only

 `EMPTY_RADIUS`      2            Guard proximity that clears a fake or abandoned
                                alarm

 `FOOTSTEP_RADIUS`   4            Thief hears the Guard within this grid distance (0 =
                                off)

 `FOOTPRINTS_ON`     false        Optional feature (`S6`)

 `FOOTPRINT_TURNS`   3            How long prints last, if on

 `EARLY_PING_TURN`   5            Turn of the Guard’s sector ping (0 = off)

 `CHEST_DIST`        5 to 6       Grid distance from the centre tile

Name                    Default            Notes

`CHEST_SPACING`           8                  Minimum grid distance between chests

`THIEF_START_MIN`         6                  Minimum path distance from the Thief start to the
                                           nearest pick square of every chest

`MIN_THIEF_STARTS`        10                 Minimum number of valid start tiles on a map

`OBSTACLES`               12 to 20           Rocks plus trees

`GRACE_SECONDS`           30                 Pause per disconnect

`GRACE_TOTAL`             90                 Total disconnect pause per round

`AFK_LIMIT`               3                  Consecutive timeouts before forfeit

`CONFIG_VERSION`          string             Stored with every round result

## 4. The map
ID     Rule

`M1`     The board is `GRID` by `GRID`. The centre tile is (7,7).
       Tile types: open, rock, tree, chest. Rocks, trees and
       chests block movement. Nothing blocks light.

`M2`     There are exactly 3 chests. Each is at grid distance
       `CHEST_DIST` from the centre, at least
       `CHEST_SPACING` from every other chest, and has
       at least 3 open tiles next to it (its pick squares).

`M3`     Each round picks one of at least 3 hand-made chest
       layouts at random, then applies a random rotation
       or mirror (these keep every distance the same).
       Obstacles are then placed from the round seed. A
       round never reuses the previous round’s layout
       preset. Every hand-made layout must pass `M7` with
       no obstacles.

 ID       Rule

 `M4`       Obstacle count is within `OBSTACLES`. Obstacles
          never go on the centre tile or on enough pick
          squares to leave fewer than 3 per chest. All open
          tiles must form one connected region.

 `M5`       The Guard starts on the centre tile.

 `M6`       The Thief starts on a random open edge tile whose
          path distance to the nearest pick square of every
          chest is at least `THIEF_START_MIN`. At least
          `MIN_THIEF_STARTS` such tiles must exist,
          otherwise the map is rejected.

 `M7`       Catch-path rule. For a pick square P, cp(P) is the
          path distance from the centre to the nearest open
          tile within grid distance 1 of P (P included).
          Required: for each chest, at least one pick square P
          has a catch tile q (within grid distance 1 of P, P
          included) that the Guard can reach from the centre
          within `PICK_TURNS` - 1 Leap-aware turns — evaluated
          from BOTH cooldown states (Leap ready and Leap
          recovering; the catch tile may differ between the
          two states but the pick square must be the same).
          Other pick squares need not be catchable. Each
          chest's smallest cp(P) must still be at least 3.
          Otherwise the map is rejected.

 `M8`       The same seed always produces the same map. The
          seed and `CONFIG_VERSION` are stored with every
          round. Each round, including sudden death, gets a
          new seed.

 `M9`       If validation fails, regenerate with a new seed up to
          50 times, then fall back to a pre-validated obstacle-
          free layout (which must pass `M7`).

## 5. Roles and actions
Each player takes exactly one action per turn.

### Thief actions
 Action            Rule                                           Limit

 Move              1 step to an open tile next to you             None

 Action            Rule                                                   Limit

 Pick lock         Only when you start the turn next to a chest. You      None
                   do not move. Progress goes up by 1

 Raise lantern     Radius `LANTERN_THIEF` this turn. Your exact tile        `THIEF_LANTERNS`
                   glows on the Guard’s screen

 Place decoy       Trigger an alarm at a chest (see `A6`)                   `DECOYS`

 Wait              Do nothing                                             None

### Guard actions
 Action            Rule                                                   Limit

 Move              A path of `GUARD_SPEED` (1) step to an open tile     None
                   next to you — normal walking

 Leap (a Move)     While Leap is ready, a Move path of                   Once per
                   `GUARD_LEAP_DIST` (2) steps in ONE straight           `GUARD_LEAP_CD`
                   orthogonal direction (north, south, east or          recovery cycle
                   west — no turning, no diagonals). Every tile on
                   the path, midpoint included, must be open: Leap
                   cannot pass through or land on rocks, trees or
                   chests. While recovering, a 2-step path is
                   invalid and becomes Wait. Walking, Lantern and
                   Wait never consume readiness; any completed
                   turn while recovering restores it, so Leap is
                   ready again on the turn after the recovery turn.
                   Every round starts with Leap ready. Leap is still
                   a `move` action — the server sees a 2-step path.

 Raise lantern     Radius `LANTERN_GUARD` this turn. Your exact tile        `GUARD_LANTERNS`
                   glows on the Thief’s screen

 Wait              Do nothing                                             None

 ID       Rule

 `A1`       A missing, late or invalid action becomes Wait. A
          missing action also counts as a timeout (`T7`).

 `A2`       Move paths are validated by the server. Players can
          pass each other mid-path. Only final positions
          matter.

 `A3`       Pick progress is one counter with a chest ID. A valid
          Pick at the same chest as last turn adds 1. A Pick
          that starts progress sets it to 1. Reaching
          `PICK_TURNS` opens the chest.

 `A4`       Any action other than a valid Pick sets progress to
          0. This includes Move, Wait, Lantern, Decoy and a
          timeout.

 ID   Rule

 `A5`   Lantern uses are spent when the action resolves. A
      lantern with 0 uses left is invalid (Wait). A player
      who raises a lantern does not move that turn.

 `A6`   Decoy may target any chest where the Thief has no
      pick progress at the start of the turn. The Thief can
      be anywhere. It counts as an alarm trigger (`AL2`).
      The Thief does not move that turn.

 `A7`   Resource counters are never sent to the opponent.

## 6. Senses
 ID   Rule

 `S1`   A tile is visible to a player if its grid distance to that
      player’s end-of-turn position is at most their radius:
      `VISION_BASE` normally, or the lantern radius on a
      lantern turn. Obstacles do not block sight.

 `S2`   You see the opponent if they are on a visible tile, or
      if they raised a lantern this turn. Positions are
      evaluated after movement.

 `S3`   A lantern glow shows the raiser’s exact tile for that
      turn only.

 `S4`   All 3 chest pins are always known to both players.

 `S5`   Terrain you have seen stays drawn dimly. The client
      builds this from earlier views. The server never
      remembers opponent positions. The client may
      show a fading last-seen marker labelled with how
      many turns ago.

 `S6`   Footprints (optional, Guard only, needs
      `FOOTPRINTS_ON`): every tile the Thief leaves
      keeps a print for `FOOTPRINT_TURNS`. The Guard
      sees a print only if that tile is in the Guard’s current
      vision. Prints show age, not direction.

 ID    Rule

 `S7`    Footsteps (Thief only): at the end of a turn, if the
       Guard is within `FOOTSTEP_RADIUS` and outside
       the Thief’s current vision, the Thief sees one faint
       pulse pointing north, east, south or west along the
       larger axis gap (ties go vertical). It carries no
       distance.

 `S8`    Early ping (Guard only): at the end of turn
       `EARLY_PING_TURN` the Guard learns which of 9
       sectors (3 by 3, each 5 by 5 tiles) holds the Thief.
       The Thief sees a faint ‘you were heard’ icon that
       same turn.

## 7. Alarms
 ID    Rule

 `AL1`   Each chest has an alarm state: none, ringing or
       empty, plus turnsLeft.

 `AL2`   Triggers: (a) the Thief’s pick progress goes from 0
       to 1 at that chest; (b) a decoy is placed at that
       chest, taking effect `DECOY_DELAY` turns after
       placement (default 0). Both have the same effect.

 `AL3`   A trigger sets the status to ringing and turnsLeft
       to `ALARM_TURNS`, even if the alarm was already
       ringing or empty. The banner text is identical for
       real and fake (‘Chest B is being opened’). If it was
       already ringing, the banner flashes again.

 `AL4`   Continuing a real pick (progress 2, 3, 4) is not a
       trigger.

 `AL5`   After a trigger on turn t, the Guard sees the alarm
       in views after turns t to t+`ALARM_TURNS`-1, then it
       disappears. With `ALARM_TURNS` = `PICK_TURNS`,
       an unbroken real pick finishes on the last ringing
       turn.

 ID    Rule

 `AL6`   Empty check: at the end of resolution, for each
       ringing alarm at chest c, if the Guard is within
       `EMPTY_RADIUS` (grid distance) of c and the Thief’s
       progress at c is 0, the status becomes empty and
       shows ‘Empty’ until it expires. If progress at c is
       above 0 it stays ringing. This lets a Guard verify an
       alarm by approaching. It is intentional.

 `AL7`   A real alarm keeps ringing after the Thief walks
       away until it expires or `AL6` clears it.

 `AL8`   Real and fake alarms have identical wire format:
       chest, status, turnsLeft. No flag distinguishes
       them.

 `AL9`   The Thief’s own view shows each current alarm
       with a private label (Real or Decoy). The Guard
       never gets this label.

## 8. Turn resolution (in this order)
 1. Collect. Both players lock in, or the deadline passes. Missing or invalid actions
    become Wait (`A1`).
 2. Spend. Deduct lantern and decoy uses.
 3. Move. Both players move simultaneously from their start-of-turn positions. Only final
    positions are used afterwards.
 4. Catch check. If the grid distance between the final positions is 1 or less (same tile or
    next to each other), the Guard wins by catch. The round ends. No pick progress or
    alarm changes are applied.
 5. Pick and decoy. Apply `A3`, `A4`, `A6` and the alarm triggers. If pick progress reaches
    `PICK_TURNS`, the Thief wins by opening the chest.
 6. Alarm upkeep. Decrement turnsLeft for alarms not triggered this turn and remove
    those that reach 0. Then run the empty check (`AL6`).
 7. Traces. Update footsteps, the early ping and (if on) footprints.
 8. Turn limit. If this was turn `MAX_TURNS` and the round has not ended, the Guard wins
    by timeout.

 9. Publish. Build each player’s view (section 10), send it, play the `REVEAL_MS` pause,
    then start the next turn.

### Consequences of this order:
 • A Thief caught on the 4th picking turn does not open the chest (step 4 comes before
      step 5).
 • A Thief who completes the 4th pick on turn 30 wins (step 5 comes before step 8).
 • A Guard who catches on turn 30 wins by catch, not timeout.
 • After an alarm on turn t, the Guard has 3 informed moves and needs a
      catch tile within Leap-aware reach (about 1.5 tiles per turn). `M7`
      guarantees one exists for every chest in both cooldown states. A Guard
      who also guessed the chest correctly on the first picking turn (a blind
      move) can cover more. The balance test must confirm the Thief is not
      hopeless.

## 9. Round, match and tiebreak
 ID       Rule

 `R1`       A round ends when the Thief opens a chest (Thief
          wins), the Guard catches the Thief (Guard wins), or
          turn `MAX_TURNS` ends (Guard wins). There are no
          draws.

 `R2`       A match is 2 rounds with roles swapped. The first
          Thief is chosen by a seeded coin flip when the
          room starts.

 `R3`       The match winner is whoever wins more rounds. A
          1-1 result means both Thieves won or both Guards
          won.

 `R4`       Tiebreak 1. If both Thieves won, fewer turns to open
          the chest wins. If both Guards won, fewer turns to
          catch wins. A timeout counts as 30. A catch on turn
          30 also counts as 30.

ID   Rule

`R5`   Tiebreak 2. If still equal and both Guards won,
     compare the Thief’s best pick progress (highest
     consecutive picking turns reached, 0 to 3) in the
     round each player was Guard. The lower value wins.
     If both Thieves won with equal turns, go straight to
     `R6`.

`R6`   Sudden death. If still equal, play one extra round
     with a new seed. Roles come from a server coin flip
     shown to both players. The round winner wins the
     match.

`R7`   A forfeit (`T8`) ends the match immediately with a
     loss for the forfeiting player. It is recorded as a
     forfeit and uses no tiebreak maths.

## 10. What each player may know
ID   Rule

`V1`   viewFor(state, player) is the only function that
     builds data for a client or bot. It is pure.

`V2`   A view may contain: turn number, deadline, own
     role and position, own resources, visible tiles, the
     opponent’s position only under `S2`, a glow, chest
     pins, alarms (chest, status, turnsLeft), footsteps
     (Thief), footprints if on (Guard), the early ping, own
     pick progress (Thief), the Guard’s own Leap readiness
     and Leap landings (Guard view only), the Guard’s Leap
     readiness on `opponent` only while the Guard is visible
     to the Thief (S2), and opponent connection
     status.

`V3`   Before the round ends, a view must never contain:
     the opponent’s position outside `S2`, the Thief’s pick
     progress or chest target (to the Guard), any real-
     or-fake flag on an alarm (to the Guard), the
     opponent’s remaining lanterns or decoys, the
     opponent’s lock status, or the opponent’s past
     path.

 ID   Rule

 `V4`   (Optional) After the round ends the server may
      send a replay payload: both full paths, every alarm
      marked real or fake, all lantern uses and pick
      progress per turn.

 `V5`   Server response size and timing must not depend
      on hidden state. Real and fake alarms go through
      the same code path.

 `V6`   Room codes and session tokens are unguessable,
      every action is validated on the server, and
      requests are rate-limited.

 `V7`   Allowed information channels (the leak test must
      not flag these): vision under `S1` and `S2`, glows, the
      ringing or empty signal from `AL6` when the Guard
      is within `EMPTY_RADIUS` of a chest, and
      connection status.

## 11. Time, connection and AFK
 ID   Rule

 `T1`   The server stores each turn’s absolute deadline
      (turn start plus `TURN_SECONDS`). Clients show a
      countdown using the server clock offset. Actions
      arriving after the deadline are ignored. Actions
      carry a turn number, and duplicates are ignored.

 `T2`   A player can change their choice until they press
      Lock In, then it is final. The turn resolves as soon as
      both players are locked, or at the deadline. The
      opponent’s lock status is not shown during the
      turn.

 `T3`   During the reveal pause the timer is stopped and
      inputs are not accepted.

 ID    Rule

 `T4`    The bot receives only its own view (section 10),
       locks in no earlier than the human does, and
       decides from the same information a human would
       have.

 `T5`    If a player disconnects, their deadline pauses for
       up to `GRACE_SECONDS` and the opponent sees
       ‘Opponent reconnecting...’. If they do not return in
       time, their action becomes Wait and counts as a
       timeout. Total pause per round is capped at
       `GRACE_TOTAL`.

 `T6`    On rejoin with the session token, the server sends
       the current view plus that player’s own seen-
       terrain memory. Nothing else.

 `T7`    A timeout means a connected player did not lock in
       by the deadline. An explicit Wait is a lock and is not
       a timeout. The counter resets after any lock.

 `T8`    `AFK_LIMIT` consecutive timeouts forfeit the match
       (`R7`).

### Decided edge cases
 Situation                                        Result

 Both end on the same tile                        Caught (distance 0)

 Players swap tiles                               Caught (they end next to each other)

 Guard passes next to the Thief mid-path but      No catch, only final positions count
 ends 2 or more away

 Thief walks next to the Guard                    Caught

 Thief picks and the Guard ends next to the       Caught, no progress
 Thief

 Pick when not next to a chest                    Wait, progress resets

 Lantern or decoy with none left                  Wait, progress resets

 Situation                                         Result

 Move into a rock, tree or chest                   Invalid, Wait

 Guard path through an obstacle                    Invalid, Wait

 Thief restarts picking at a chest that is still   New trigger, alarm refreshes to
 ringing                                           `ALARM_TURNS`

 Decoy at a chest with an abandoned real           Allowed, refreshes
 alarm

 Decoy at a chest the Guard is already within      Becomes Empty at the end of the same turn
 `EMPTY_RADIUS` of

 Both raise lanterns                               Both glow

 Both players time out                             Both Wait, both count a timeout

 Reconnect during the reveal pause                 Player gets the latest view and waits for the
                                                   next turn

## 12. Required tests
 • Map (`M1` to `M9`): generate 10,000 seeds. All must pass validation, be connected, and
   keep chest distances, pick squares and start rules. The same seed must give the same
   map. New: no accepted map has a pick square with cp(P) above 6 or a chest whose
   smallest cp(P) is below 3, and every map has at least `MIN_THIEF_STARTS` valid starts.
 • Actions (`A1` to `A7`): each action, valid and invalid. Progress resets on every non-Pick
   action. Resources deplete correctly.
 • Senses (`S1` to `S8`): vision is symmetric and ignores obstacles. Footsteps trigger only
   inside `FOOTSTEP_RADIUS` and outside Thief vision. The early ping fires once. If
   footprints are on, prints appear only inside Guard vision.
 • Alarms (`AL1` to `AL9`): for a real pick at turn t, the alarm lasts through t+3. A fake and a
   real alarm give identical Guard views while the Guard is more than `EMPTY_RADIUS`
   from the chest. A decoy then a real pick at the same chest shows a refresh, with no
   tell. The empty check clears fakes and abandoned alarms but not an active pick.
 • Resolution (section 8): the 4th-turn catch, the turn-30 pick, the turn-30 catch, and
   the swap and same-tile cases.

 • Match (`R1` to `R7`): every combination of two round outcomes gives the expected
   winner or sudden death.
 • Leak test (`V1` to `V7`): run random games. Serialise both views each turn and assert
   nothing from `V3` appears, apart from the channels in `V7`. Also a non-interference test:
   two states that differ only in hidden data (for example real vs fake alarm with the
   Guard far away) must give byte-identical Guard views.
 • Time (`T1` to `T8`): late action ignored, duplicate ignored, pause on disconnect, cap on
   total pause, three timeouts forfeit.

### Balance test plan
 • Run seeded bot-vs-bot rounds with at least 1,000 rounds per pairing. With only 100
   rounds the margin of error is about 10 points, which cannot separate a 40% result
   from 60%.
 • Minimum bot set: 2 Guard bots (camper, responder) and 2 Thief bots (rusher, decoy
   bluffer). Add a patroller and a lantern scout if time allows. All bots add about 10%
   randomness.
 • Record: win rate per role, average round length, share of timeouts, how often the
   Guard catches within 3 turns of the first alarm, decoy and lantern use, and how often
   the Guard learns nothing before the early ping.
 • Pass: each role wins 40 to 60% averaged over the matrix, no single pairing is worse
   than 25 to 75, and a 1-1 match reaches sudden death less than 20% of the time.
 • Follow with 5 to 10 human matches before freezing. Bots do not find human strategies.

 If the Thief wins too often                  If the Guard wins too often

 `DECOYS` to 1                                  `LANTERN_THIEF` up or `GUARD_LANTERNS`
                                              down

 `DECOY_DELAY` to 1                             `FOOTSTEP_RADIUS` up

 `EARLY_PING_TURN` earlier, or add a second     `PICK_TURNS` down to 3 (`ALARM_TURNS`
 ping                                         follows)

 `FOOTSTEP_RADIUS` down                         `EARLY_PING_TURN` later or off

 Turn `FOOTPRINTS_ON` and widen the print       Test a Guard start away from the centre
 view

Change one constant at a time and bump `CONFIG_VERSION` on every change.

## 13. Build plan (3 days left from 17 Dec)
Submissions close at midnight on 20 Dec (check the event page for the exact time). The
AWS rule: using an AWS service or an AWS open-source tool is required to win a prize.

 Day           Work

 Thu 17 Dec    Engine as one pure function, config file, map
               generator with the `M7` check, viewFor, resolution
               and leak tests, 2 Guard bots and 2 Thief bots, first
               balance run in the terminal

 Fri 18 Dec    Browser client: fog drawing, tap-to-move, action
               buttons, Lock In, reveal pause, play vs bot end to
               end. Then the game server with rooms

 Sat 19 Dec    Deploy on AWS, rejoin, snow and sound, balance
               tuning from human tests, record the demo video

 Sun 20 Dec    Buffer, writeup, repo, video upload. Submit well
               before midnight

### Priority
 • Must: sections 4 to 11 except the optional rules, the bot, vs-bot play, the leak test, the
    balance run, a deployed build, the video.
 • Should: two-player rooms with rejoin, snow and sound, a share card.
 • Optional (only if ahead): footprints, replay payload (`V4`), disconnect grace
    accounting beyond a single pause.
 • Cut: tournament mode, spectator screen, the 3 by 3 bot matrix, a tutorial round (use a
    skippable three-icon intro instead), rate limiting beyond the basics.

Server choice (recommended): one small always-on Node.js WebSocket server holding
rooms in memory with authoritative timers, and a static front end on Amplify or `S3`. The
alternative, stored deadlines on API Gateway WebSockets, Lambda and DynamoDB,
avoids a server but makes strict turn timeouts awkward. If the page is served over HTTPS,
the WebSocket must use wss (TLS), so budget time for that. Check that your AWS credits
cover whichever you pick.

Fallback: if rooms are not working by the end of Friday, ship play-vs-bot only and say so in
the writeup. Judges see only the video, so a clean vs-bot demo is enough.

## 14. Still open
 • Keep the Thief lantern glow as an exact tile, or switch to a fuzzy area if nobody uses it.
 • Confirm `FOOTSTEP_RADIUS`, `EARLY_PING_TURN` and `THIEF_START_MIN` (6 vs 7)
   after the balance test.
 • Decide whether the Guard needs a start offset from the centre if camping still
   dominates.
 • Decide whether to turn footprints on, and with what view radius, if the Guard’s early
   game stays empty.
