# World Progression — Mining Adventure

## First release scope
Stone, Iron, Gold, Crystal, Lava and Legendary are implemented on the rebuild branch; each later zone unlocks from the preceding server-stored mission. Lava and Legendary still need visual browser acceptance before Phase 6 sign-off.

## Stone Mine map grammar
A connected world with:
- safe entrance/checkpoint and return route;
- upper gallery and lower work floor;
- at least one climbable ladder and one physically constrained vertical transition;
- one mineable stone/ore deposit;
- one worker station and a visible worker route;
- drill worksite, conveyor segment, cart loading/unloading point and warehouse;
- one maintenance interaction;
- one event location and one optional discovery;
- explicit collision, hazard and interaction geometry.

The first map should be large enough for a following camera to matter, but small enough to test the entire loop quickly. Coordinates and geometry live in data, not CSS offsets.

## Mission sequence
1. Safety briefing: reach the worksite.
2. Prospect: inspect the deposit.
3. Extract: mine a specified deposit using player action.
4. Crew: assign one worker to a task and observe arrival/work.
5. Mechanize: activate the drill and conveyor with valid prerequisites.
6. Transport: load a defined quantity into a cart/container and deliver it.
7. Store: warehouse accepts cargo subject to capacity.
8. Incident: repair one disabled machine OR rescue one trapped worker; do not introduce both until the first is stable.
9. Report: server validates the objective and persists completion.
10. Return: reload and verify checkpoint, inventory and mission state.

## Later zone progression
- Iron Mine: heavier machinery, metal ore, first machine upgrade and spare-parts dependency.
- Gold Mine: higher value deposits, energy budgeting and worker scheduling trade-offs. Implemented as a 3,800 × 1,180 world with three floors, a continuous upper gallery, gold and iron production, a gated crystal spur, a crusher→conveyor→cart→warehouse line, worker/robot sites, and a scripted crusher-seize incident. Gold-1 completion unlocks it only from the server-stored Iron-1 snapshot. Its own machine tuning and single-spare manifest make scheduling and repair materially different from Iron; see `P5-GOLD-ZONE.md`.
- Crystal Mine: navigation puzzle, robot scouting and hidden chambers. Implemented in `P5-CRYSTAL-ZONE.md`: a three-level prism maze with two collision-backed gates, a crew-only crystal shelf that requires robot mining, and three proximity-inspected chambers saved in the account snapshot. Unlock is server-owned after stored Gold-1 completion; PR #117's CI checks passed.
- Lava Mine: implemented in `P5-LAVA-ZONE.md`: a three-level fissure/pressure mine with Lava-specific deposits and production, server-owned unlock after stored Crystal-1 completion, persisted steam shutdown, scripted drill seizure, repair and trapped-worker rescue. Full automated Node suite passes on the active branch; visual browser acceptance remains to be performed.
- Legendary Mine: implemented in `P5-LEGENDARY-ZONE.md`: a three-deck archive/logistics circuit, a two-worker gate plus stored-delivery prerequisite, a repairable resonance incident, paired-machine shield, pulse corridor and mineable guardian encounter. Unlock is server-owned after stored Lava-1 completion.
Unlock requirements must be server-owned and tied to completed milestones, not localStorage flags.

## Vertical traversal
A ladder, lift or cart is a physical world object with collision, boarding/call state, movement, destination constraints and persisted checkpoint behavior. A visual animation that changes a floor label is not sufficient. Passenger lift and rideable cart are later slices after Stone Mine baseline.

## World events
Each event definition specifies trigger, affected entities/geometry, warning, player/crew response, resolution, failure consequence, cooldown and persisted outcome. Start with deterministic scripted events for reliable tests. Randomized scheduling is deferred.

## Secrets and discoveries
Discovery requires proximity and a real interaction or puzzle. Discovery state is account-scoped and server-validated. No client-only stash may grant currency or progression.

## Save points
Checkpoint is committed only after server acknowledgement. A safe return location is maintained separately from transient predicted movement. On reconnect, restore last acknowledged state and explain any uncommitted movement loss.

## Content acceptance
Every new zone must ship with a map data file, collision test, route reachability test, mobile viewport test, mission progression test, server persistence test, asset audit and a short recorded playthrough.